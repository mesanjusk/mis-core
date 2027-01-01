// Every item and add-on of an order is a job with its own number (J-1, J-2…),
// made by MIS, so each vendor's account shows the order and the job.
//
//   - an add-on or work step goes to the vendor chosen for it on the order;
//   - an item goes to its usual vendor, else to SK Digital (our own shop). An
//     item whose work steps were ticked gets no job of its own: the steps are
//     the work;
//   - an order that is only a note is one job;
//   - work taken off the order cancels its job. The number is not used again.
//
// Nothing reaches a vendor's account by itself. When a vendor's job is done its
// expected cost waits in "bills to confirm"; confirmJobCost posts it.

const { v4: uuid } = require("uuid");
const Orders = require("../repositories/order");
const Items = require("../repositories/items");
const ProductionJob = require("../repositories/productionJob");
const VendorMaster = require("../repositories/vendorMaster");
const { ensureInHouseVendor } = require("./inHouseVendorService");
const { nextProductionJobNumber, upsertVendorJob } = require("./vendorJobService");
const { mapVendorJobType } = require("../utils/orderHelpers");
const { isEnquiry } = require("../utils/orderNumbers");
const { ORDER_STAGES, isClosedStage, normalizeLegacyStage } = require("../constants/orderStages");
const logger = require("../utils/logger");

const key = (v) => String(v ?? "").trim().toLowerCase();
const money = (n) => Math.round((Number(n) || 0) * 100) / 100;
const refuse = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const CLOSED = new Set(["cancelled", "lost"]);
const NOT_WORK = new Set(["order note"]);

/** What an order needs done: [{ order_key, work_name, quantity, estimatedCost, vendorUuid, vendorName, done, own }] */
async function workOf(order) {
  const services = (order.workRows || []).filter((r) => r.type === "service" && r.addonKey && r.status !== "cancelled");
  const wanted = services.map((r) => ({
    order_key: `work:${r.workRowId}`, work_name: `${r.sourceItemName}: ${r.itemName}`, quantity: Number(r.requiredQty) || 0,
    estimatedCost: money((Number(r.estimatedCost) || 0) * (Number(r.requiredQty) || 1)),
    vendorUuid: r.assignedVendorCustomerUuid || "", vendorName: r.assignedVendorName || "", done: r.status === "done",
  }));
  // Vendors typed in by hand on the order already have their own jobs.
  if (order.vendorAssignments?.length) return wanted;

  // Lines whose work is already listed step by step.
  const covered = services.filter((r) => r.isStep || r.addonKey.startsWith("card:")).map((r) => key(r.sourceItemName));
  const lines = (order.Items || []).filter((l) => (l.itemType || "finished_item") === "finished_item" && key(l.Item) && !NOT_WORK.has(key(l.Item)) && l.Remark !== "Additional charge");
  const own = [];
  const seen = new Map();
  for (const line of lines) {
    const name = key(line.Item), n = (seen.get(name) || 0) + 1;
    seen.set(name, n);
    if (covered.includes(name)) continue;
    own.push({ order_key: `item:${name}:${n}`, work_name: String(line.Item).trim(), quantity: Number(line.Quantity) || 0, itemUuid: line.Item_uuid });
  }
  if (!own.length && !wanted.length) {
    // From Google Drive: the job starts with its first print file.
    if (order.driveWork?.waitPrint && ORDER_STAGES.indexOf(order.stage) < ORDER_STAGES.indexOf("print")) return [];
    own.push({ order_key: "note", work_name: String(order.orderNote || "Order").trim().slice(0, 120), quantity: order.driveWork?.print?.quantity || 1 });
  }
  if (own.length) {
    const items = await Items.find({ Item_uuid: { $in: own.map((o) => o.itemUuid).filter(Boolean) } }).select("Item_uuid preferredVendorUuids defaultPurchaseRate").lean();
    const usual = await VendorMaster.find({ Vendor_uuid: { $in: items.flatMap((i) => i.preferredVendorUuids || []) }, Active: { $ne: false } }).select("Vendor_uuid Vendor_name").lean();
    const inHouse = await ensureInHouseVendor();
    for (const { itemUuid, ...work } of own) {
      const item = items.find((i) => i.Item_uuid === itemUuid);
      const vendor = usual.find((v) => (item?.preferredVendorUuids || []).includes(v.Vendor_uuid)) || inHouse;
      wanted.push({ ...work, own: true, estimatedCost: money((Number(item?.defaultPurchaseRate) || 0) * work.quantity), vendorUuid: vendor?.Vendor_uuid || "", vendorName: vendor?.Vendor_name || "" });
    }
  }
  return wanted;
}

/** Brings the order's jobs in line with its items and add-ons. */
async function syncOrderJobs(orderUuid, { user = "" } = {}) {
  const order = await Orders.findOne({ Order_uuid: orderUuid }).lean();
  if (!order || isEnquiry(order) || order.isTemporary) return [];
  const before = await ProductionJob.find({ order_uuid: orderUuid, order_key: { $gt: "" } }).lean();
  if (CLOSED.has(order.stage)) {
    await ProductionJob.updateMany({ order_uuid: orderUuid, order_key: { $gt: "" }, billedAt: null }, { $set: { status: "cancelled" } });
    return ordersJobs(orderUuid);
  }
  const wanted = await workOf(order);
  const now = new Date();
  for (const work of wanted) {
    const old = before.find((j) => j.order_key === work.order_key);
    if (old?.billedAt) continue;
    // An item's vendor and progress are kept on its job; an add-on's on the order.
    const keep = work.own && old && old.status !== "cancelled";
    const vendorUuid = keep ? old.vendor_uuid : work.vendorUuid, vendorName = keep ? old.vendor_name : work.vendorName;
    const done = keep ? old.status === "completed" : Boolean(work.done);
    const fields = {
      order_number: order.Order_Number, work_name: work.work_name, quantity: work.quantity, estimatedCost: work.estimatedCost,
      vendor_uuid: vendorUuid, vendor_name: vendorName, status: done ? "completed" : vendorUuid ? "sent" : "draft",
      job_type: mapVendorJobType(work.work_name), expected_completion: order.dueDate || null,
      notes: `Order ${order.Order_Number}: ${work.work_name}`, print_details: work.order_key === "note" ? order.driveWork?.print?.details || "" : "",
      doneAt: done ? old?.doneAt || now : null, doneBy: done ? old?.doneBy || user : "",
      linkedOrders: [{ orderUuid, orderNumber: order.Order_Number, orderItemLineId: work.order_key, quantity: work.quantity, outputQuantity: work.quantity }],
    };
    if (old) {
      await ProductionJob.updateOne({ _id: old._id, billedAt: null }, { $set: fields });
      continue;
    }
    try {
      await ProductionJob.create({ job_uuid: uuid(), job_number: await nextProductionJobNumber(), job_category: "general", order_uuid: orderUuid, order_key: work.order_key, job_date: now, createdBy: user || "system", ...fields });
    } catch (err) {
      if (err?.code !== 11000) throw err; // another save of the same order made it first
    }
  }
  const keys = wanted.map((w) => w.order_key);
  await ProductionJob.updateMany({ order_uuid: orderUuid, order_key: { $gt: "", $nin: keys }, billedAt: null }, { $set: { status: "cancelled" } });
  return ordersJobs(orderUuid);
}

const ordersJobs = (orderUuid) => ProductionJob.find({ order_uuid: orderUuid }).sort({ job_number: 1 }).lean();

/** Staff choose who does a job, or mark it done. */
async function updateJob(jobUuid, { vendorUuid, done, user = "" } = {}) {
  const job = await ProductionJob.findOne({ job_uuid: String(jobUuid || "") }).lean();
  if (!job || job.status === "cancelled") throw refuse(404, "This job is not on the order any more. Reload the page.");
  if (!job.order_key) throw refuse(409, "This job was made by hand. Change it on the Vendors page.");
  if (job.billedAt) throw refuse(409, "The bill for this job is already in the vendor's account.");
  if (job.order_key.startsWith("work:")) {
    const { updateServiceWork } = require("./addonWorkService");
    await updateServiceWork({ orderId: job.order_uuid, workRowId: job.order_key.slice(5), vendorUuid, done, user });
    if (done === true) await moveWithJobs(job.order_uuid, user);
    return ProductionJob.findOne({ job_uuid: job.job_uuid }).lean();
  }
  const set = {};
  let vendor = job.vendor_uuid;
  if (typeof vendorUuid === "string") {
    const found = vendorUuid ? await VendorMaster.findOne({ Vendor_uuid: vendorUuid, Active: { $ne: false } }).lean() : null;
    if (vendorUuid && !found) throw refuse(400, "This vendor is not in the vendor list.");
    vendor = found?.Vendor_uuid || "";
    Object.assign(set, { vendor_uuid: vendor, vendor_name: found?.Vendor_name || "" });
  }
  const isDone = typeof done === "boolean" ? done : job.status === "completed";
  if (isDone && !vendor) throw refuse(400, "Choose who did this work first.");
  const wasDone = job.status === "completed";
  Object.assign(set, { status: isDone ? "completed" : vendor ? "sent" : "draft", doneAt: isDone ? (wasDone ? job.doneAt : new Date()) : null, doneBy: isDone ? (wasDone ? job.doneBy : user) : "" });
  await ProductionJob.updateOne({ _id: job._id, billedAt: null }, { $set: set });
  if (done === true) await moveWithJobs(job.order_uuid, user);
  return ProductionJob.findOne({ _id: job._id }).lean();
}

const STAGE_OF = [[/design/i, "new_design"], [/print/i, "print"], [/fram|fit|install|mount/i, "fitting"], [/lamin|cut|bind|pack|fold|crease/i, "bind_packing"]];
const WAITING = new Set(["hold", "customer"]);
/** The work of a job without its item: "Flex Banner: Lamination: Matte" is Lamination: Matte. */
const stageOfJob = (job) => {
  const [item, ...rest] = String(job.work_name || "").split(": ");
  const work = rest.join(": ") || item;
  return STAGE_OF.find(([name]) => name.test(work))?.[1] || "print";
};

/**
 * A job was marked done, so nobody has to move the order as well: it goes to the
 * stage of the first job still open, and to Ready when none is. Never backwards,
 * and never when it is on hold or with the customer.
 */
async function moveWithJobs(orderUuid, user) {
  const order = await Orders.findOne({ Order_uuid: orderUuid }).select("stage").lean();
  const now = normalizeLegacyStage(order?.stage);
  if (!order || isClosedStage(now) || WAITING.has(now)) return;
  const open = await ProductionJob.find({ order_uuid: orderUuid, status: { $nin: ["completed", "cancelled"] } }).select("work_name").lean();
  const at = (stage) => ORDER_STAGES.indexOf(stage);
  const next = open.map(stageOfJob).sort((a, b) => at(a) - at(b))[0] || "ready";
  if (at(next) <= at(now) || next === "new_design") return;
  try {
    await require("./orderLifecycleService").updateOrderStage({ orderId: String(order._id), stage: next, user });
  } catch (err) {
    logger.warn({ err: err.message, orderUuid }, "The order did not move with its job");
  }
}

/** The order is delivered, so the work was done: staff need not tick each job. */
async function finishOrderJobs(orderUuid, { user = "" } = {}) {
  await Orders.updateOne({ Order_uuid: orderUuid }, { $set: { "workRows.$[r].status": "done" } },
    { arrayFilters: [{ "r.type": "service", "r.addonKey": { $gt: "" }, "r.assignedVendorCustomerUuid": { $gt: "" }, "r.status": { $nin: ["done", "cancelled"] } }] });
  await ProductionJob.updateMany(
    { order_uuid: orderUuid, order_key: { $gt: "" }, vendor_uuid: { $gt: "" }, billedAt: null, status: { $nin: ["completed", "cancelled"] } },
    { $set: { status: "completed", doneAt: new Date(), doneBy: user } });
}

/**
 * Confirm: posts the cost of a finished job to its vendor's account, with the
 * order and job numbers. Work by our own shop is only recorded; we do not owe
 * ourselves. correct: change an amount that was already confirmed.
 */
async function confirmJobCost(jobUuid, { amount, user = "", correct = false } = {}) {
  const cost = Number(amount);
  if (amount === "" || amount == null || !Number.isFinite(cost) || cost < 0 || cost > 10000000) throw refuse(400, "Enter the vendor's amount, 0 if there is no charge.");
  const job = await ProductionJob.findOne({ job_uuid: String(jobUuid || ""), order_key: { $gt: "" } }).lean();
  if (!job) throw refuse(404, "Job not found");
  if (job.status !== "completed") throw refuse(409, "Mark the job done first.");
  if (job.billedAt && !correct) throw refuse(409, "This bill is already confirmed.");
  const { matchedCount } = await ProductionJob.updateOne({ _id: job._id, billedAt: job.billedAt }, { $set: { billedAt: new Date(), billedBy: user } });
  if (!matchedCount) throw refuse(409, "This bill is already confirmed.");
  try {
    const vendor = await VendorMaster.findOne({ Vendor_uuid: job.vendor_uuid }).lean();
    if (!vendor) throw refuse(400, "Choose the vendor of this job first.");
    if (vendor.In_house) await ProductionJob.updateOne({ _id: job._id }, { $set: { jobValue: money(cost), totalCost: money(cost) } });
    else {
      await upsertVendorJob({
        jobCategory: job.job_category, jobUuid: job.job_uuid, vendorUuid: job.vendor_uuid, vendorName: job.vendor_name, status: "completed",
        amount: money(cost), createdBy: user || "system", notes: `J-${job.job_number}, Order ${job.order_number}: ${job.work_name}`,
      });
      await ProductionJob.updateOne({ _id: job._id }, { $set: { totalCost: money(cost) } });
    }
  } catch (err) {
    await ProductionJob.updateOne({ _id: job._id }, { $set: { billedAt: job.billedAt, billedBy: job.billedBy } });
    throw err;
  }
  return ProductionJob.findOne({ _id: job._id }).lean();
}

module.exports = { syncOrderJobs, ordersJobs, updateJob, finishOrderJobs, confirmJobCost };
