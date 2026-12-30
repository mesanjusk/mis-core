// The dashboard: one picture from enquiry to payment, worked out from what is
// already in MIS. Staff type nothing for it.
//   enquiry -> order -> jobs -> delivery -> payment, and who did how much.
const Orders = require("../repositories/order");
const Customers = require("../repositories/customer");
const Transaction = require("../repositories/transaction");
const Users = require("../repositories/users");
const ProductionJob = require("../repositories/productionJob");
const VendorMaster = require("../repositories/vendorMaster");

const DAY = 86400000;
const round = (n, p = 1) => Math.round(n * 10 ** p) / 10 ** p;
const money = (n) => round(Number(n) || 0, 2);
const average = (list) => (list.length ? round(list.reduce((s, n) => s + n, 0) / list.length) : null);
const ORDER = { Order_Number: { $gt: 0 }, isTemporary: { $ne: true } };
const ENQUIRY = { Enquiry_Number: { $gt: 0 }, Order_Number: { $not: { $gt: 0 } } };
const STAGE_GROUPS = [
  ["design", "Design", ["enquiry", "quoted", "approved", "new_design", "old_design", "approval", "hold", "customer", "ready_to_print"]],
  ["print", "Print", ["print"]],
  ["postprint", "Post print", ["fitting", "bind_packing"]],
  ["ready", "Ready to deliver", ["ready"]],
];
const WORK_LIMIT = 300;
const DELIVERED_LIMIT = 100;

async function namesOf(orders) {
  const ids = [...new Set(orders.map((o) => o.Customer_uuid).filter(Boolean))];
  const rows = ids.length ? await Customers.find({ Customer_uuid: { $in: ids } }).select("Customer_uuid Customer_name").lean() : [];
  return new Map(rows.map((c) => [c.Customer_uuid, c.Customer_name]));
}

/** Delivered orders the customer has not fully paid. */
async function toCollect() {
  const orders = await Orders.find({ ...ORDER, stage: "delivered", billStatus: { $ne: "paid" }, manualBillStatus: { $ne: "paid" }, archivedBillAt: null })
    .select("Order_uuid Order_Number Customer_uuid Items.Amount extraCharges saleSubtotal Amount createdAt").sort({ createdAt: 1 }).limit(2000).lean();
  if (!orders.length) return { count: 0, amount: 0, rows: [] };
  const [paid, names] = await Promise.all([
    Transaction.aggregate([
      { $match: { Order_uuid: { $in: orders.map((o) => o.Order_uuid) }, Source: { $regex: "^business:customer_(receipt|advance)" } } },
      { $group: { _id: "$Order_uuid", paid: { $sum: "$Total_Debit" } } },
    ]),
    namesOf(orders),
  ]);
  const paidBy = new Map(paid.map((p) => [p._id, p.paid]));
  const rows = orders.map((o) => {
    const lines = (o.Items || []).reduce((s, i) => s + (Number(i.Amount) || 0), 0) || Number(o.saleSubtotal) || Number(o.Amount) || 0;
    const total = lines + (o.extraCharges || []).reduce((s, c) => s + (Number(c.amount) || 0), 0);
    return { orderId: String(o._id), number: o.Order_Number, customerUuid: o.Customer_uuid, customerName: names.get(o.Customer_uuid) || "", total: money(total), balance: money(total - (paidBy.get(o.Order_uuid) || 0)), billed: total > 0 };
  }).filter((r) => r.balance > 0 || !r.billed);
  return { count: rows.length, amount: money(rows.reduce((s, r) => s + Math.max(0, r.balance), 0)), rows: rows.slice(0, 100) };
}

/** The orders delivered since a date: how many, and the latest of them. */
async function deliveredSince(from) {
  const filter = { ...ORDER, stage: { $in: ["delivered", "paid"] }, stageHistory: { $elemMatch: { stage: "delivered", timestamp: { $gte: from } } } };
  const [count, orders] = await Promise.all([
    Orders.countDocuments(filter),
    Orders.find(filter).select("Order_Number Customer_uuid stageHistory.stage stageHistory.timestamp").sort({ updatedAt: -1 }).limit(DELIVERED_LIMIT).lean(),
  ]);
  const names = await namesOf(orders);
  const rows = orders.map((o) => ({
    orderId: String(o._id), number: o.Order_Number, customerName: names.get(o.Customer_uuid) || "",
    deliveredAt: o.stageHistory.filter((h) => h.stage === "delivered").pop()?.timestamp || null,
  })).sort((a, b) => new Date(b.deliveredAt) - new Date(a.deliveredAt));
  return { count, rows };
}

/** Jobs still to be done, and finished ones whose bill waits for Confirm. */
async function jobLists({ accounts }) {
  const inHouse = new Set((await VendorMaster.find({ In_house: true }).select("Vendor_uuid").lean()).map((v) => v.Vendor_uuid));
  const [open, done] = await Promise.all([
    ProductionJob.find({ order_key: { $gt: "" }, status: { $in: ["draft", "sent", "in_progress"] } }).sort({ job_number: 1 }).limit(WORK_LIMIT).lean(),
    accounts ? ProductionJob.find({ order_key: { $gt: "" }, status: "completed", billedAt: null, vendor_uuid: { $nin: [...inHouse, ""] } }).sort({ doneAt: 1 }).limit(WORK_LIMIT).lean() : [],
  ]);
  const orders = await Orders.find({ Order_uuid: { $in: [...new Set([...open, ...done].map((j) => j.order_uuid))] } }).select("Order_uuid Customer_uuid dueDate").lean();
  const names = await namesOf(orders), byUuid = new Map(orders.map((o) => [o.Order_uuid, o]));
  const view = (j) => ({
    jobUuid: j.job_uuid, number: `J-${j.job_number}`, orderNumber: j.order_number, orderId: String(byUuid.get(j.order_uuid)?._id || ""),
    customerName: names.get(byUuid.get(j.order_uuid)?.Customer_uuid) || "", work: j.work_name, quantity: j.quantity, vendorUuid: j.vendor_uuid, vendorName: j.vendor_name,
    inHouse: inHouse.has(j.vendor_uuid), estimatedCost: j.estimatedCost || 0, doneAt: j.doneAt, dueDate: byUuid.get(j.order_uuid)?.dueDate || null,
  });
  return { open: open.map(view), toConfirm: done.map(view) };
}

/** What each person did between two dates, from the stages and jobs they finished. */
async function performance(from, to) {
  const inTime = (d) => d && new Date(d) >= from && new Date(d) <= to;
  const [users, orders, jobs] = await Promise.all([
    Users.find({}).select("User_name User_group").lean(),
    Orders.find({ isTemporary: { $ne: true }, updatedAt: { $gte: from } }).select("Order_Number Enquiry_Number enquiryDate createdAt createdBy confirmedBy stage stageHistory dueDate Status.Assigned").limit(20000).lean(),
    ProductionJob.find({ order_key: { $gt: "" }, doneAt: { $gte: from, $lte: to } }).select("doneBy").lean(),
  ]);
  const key = (v) => String(v || "").trim().toLowerCase();
  const rows = new Map(users.filter((u) => u.User_name).map((u) => [key(u.User_name), { name: u.User_name, group: u.User_group, enquiries: 0, converted: 0, orders: 0, steps: 0, late: 0, hours: [], jobs: 0, open: 0 }]));
  const add = (who, field) => { const r = rows.get(key(who)); if (r) r[field] += 1; return r; };
  for (const o of orders) {
    const ordered = o.Order_Number > 0, last = o.Status?.[o.Status.length - 1]?.Assigned;
    const history = o.stageHistory || [];
    const start = history.findIndex((h) => !["enquiry", "quoted", "approved", "lost", "cancelled"].includes(h.stage));
    // Who followed the enquiry up: the one it was assigned to, else who took it.
    const follower = o.Enquiry_Number ? (ordered ? history[start]?.workBy : last) : "";
    const owner = rows.has(key(follower)) ? follower : o.createdBy;
    if (o.Enquiry_Number && inTime(o.enquiryDate)) add(owner, "enquiries");
    if (o.Enquiry_Number && ordered && inTime(o.createdAt)) add(owner, "converted");
    if (ordered && inTime(o.createdAt)) add(o.confirmedBy || o.createdBy, "orders");
    history.forEach((h, i) => {
      if (!i || !h.workBy || !inTime(h.timestamp) || i <= start) return;
      if (["cancelled", "lost", "paid"].includes(h.stage)) return;
      const row = add(h.workBy, "steps");
      if (!row) return;
      row.hours.push((new Date(h.timestamp) - new Date(history[i - 1].timestamp)) / 3600000);
      if (o.dueDate && new Date(h.timestamp) > new Date(+new Date(o.dueDate) + DAY)) row.late += 1;
    });
  }
  for (const j of jobs) add(j.doneBy, "jobs");
  const active = await Orders.find({ isTemporary: { $ne: true }, stage: { $nin: ["delivered", "paid", "lost", "cancelled"] } }).select({ Status: { $slice: -1 } }).lean();
  for (const o of active) add(o.Status?.[0]?.Assigned, "open");
  return [...rows.values()].map(({ hours, ...r }) => ({ ...r, onTime: r.steps ? Math.round(((r.steps - r.late) / r.steps) * 100) : null, avgHours: average(hours) }))
    .sort((a, b) => b.steps + b.jobs + b.enquiries - (a.steps + a.jobs + a.enquiries) || a.name.localeCompare(b.name));
}

async function flowSummary({ days = 30, accounts = false, team = false, userName = "" } = {}) {
  const span = Math.min(Math.max(Number(days) || 30, 1), 366);
  const to = new Date(), from = new Date(to - span * DAY);
  const [openEnquiries, taken, converted, lost, stages, delivered, jobs, collect, people] = await Promise.all([
    Orders.countDocuments({ ...ENQUIRY, stage: { $nin: ["lost", "cancelled"] } }),
    Orders.countDocuments({ Enquiry_Number: { $gt: 0 }, enquiryDate: { $gte: from } }),
    Orders.find({ Enquiry_Number: { $gt: 0 }, Order_Number: { $gt: 0 }, createdAt: { $gte: from } }).select("Order_Number Enquiry_Number enquiryDate createdAt").lean(),
    Orders.countDocuments({ ...ENQUIRY, stage: { $in: ["lost", "cancelled"] }, updatedAt: { $gte: from } }),
    Orders.aggregate([{ $match: { ...ORDER, stage: { $nin: ["delivered", "paid", "lost", "cancelled"] } } }, { $group: { _id: "$stage", n: { $sum: 1 }, late: { $sum: { $cond: [{ $and: [{ $ne: ["$dueDate", null] }, { $lt: ["$dueDate", new Date(to - DAY)] }] }, 1, 0] } } } }]),
    deliveredSince(from),
    jobLists({ accounts }),
    accounts ? toCollect() : null,
    performance(from, to),
  ]);
  const groups = STAGE_GROUPS.map(([id, label, list], i) => {
    // A stage saved by an older screen counts as design rather than vanishing.
    const mine = stages.filter((s) => list.includes(s._id) || (!i && !STAGE_GROUPS.some((g) => g[2].includes(s._id))));
    return { id, label, count: mine.reduce((s, x) => s + x.n, 0), late: mine.reduce((s, x) => s + x.late, 0) };
  });
  const me = String(userName).trim().toLowerCase();
  return {
    days: span,
    enquiries: { open: openEnquiries, taken, converted: converted.length, lost, avgDays: average(converted.map((o) => Math.max(0, (new Date(o.createdAt) - new Date(o.enquiryDate || o.createdAt)) / DAY))) },
    orders: { open: groups.reduce((s, g) => s + g.count, 0), late: groups.reduce((s, g) => s + g.late, 0), groups, delivered: delivered.count, deliveredRows: delivered.rows },
    jobs, collect,
    team: team ? people : people.filter((p) => p.name.trim().toLowerCase() === me),
  };
}

module.exports = { flowSummary, performance };
