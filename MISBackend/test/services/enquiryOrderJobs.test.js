require("../helpers/mongoSetup");
const Orders = require("../../src/repositories/order");
const Users = require("../../src/repositories/users");
const Items = require("../../src/repositories/items");
const Customers = require("../../src/repositories/customer");
const VendorMaster = require("../../src/repositories/vendorMaster");
const ItemOption = require("../../src/repositories/itemOption");
const ProductionJob = require("../../src/repositories/productionJob");
const Transaction = require("../../src/repositories/transaction");
const { createOrder } = require("../../src/services/orderCreateService");
const { confirmEnquiry, loseEnquiry, reopenEnquiry } = require("../../src/services/enquiryService");
const { updateOrderStage } = require("../../src/services/orderLifecycleService");
const { assignOrderToUser } = require("../../src/services/orderTaskService");
const { updateServiceWork } = require("../../src/services/addonWorkService");
const { confirmJobCost, ordersJobs, updateJob } = require("../../src/services/orderJobService");
const { ensureOrderNumberIndex } = require("../../src/services/orderNumberService");

jest.mock("../../src/services/unifiedWhatsAppService", () => ({ sendWhatsAppText: jest.fn().mockResolvedValue({}) }));

const make = (extra) => createOrder({ Customer_uuid: "c1", orderMode: "items", Items: [], ...extra }, { user: "Asha" });
const enquiry = async (extra) => (await make({ isEnquiry: true, orderNote: "500 cards", ...extra })).data.result;

beforeEach(async () => {
  await Orders.init();
  await Customers.create({ Customer_uuid: "c1", Customer_name: "Ravi", Mobile_number: "9000000001", Customer_group: "Customer" });
});

async function lamination(vendors = ["Shine"]) {
  await Items.create({ Item_uuid: "i1", Item_name: "Visiting Card", Item_group: "Cards" });
  for (const name of vendors) await VendorMaster.create({ Vendor_uuid: name, Vendor_name: name, Vendor_groups: ["Lamination"] });
  await ItemOption.create({ optionUuid: "o1", name: "Lamination", scope: "all", selection: "one", status: "active", choices: [{ choiceUuid: "m1", label: "Matte", priceType: "per_piece", amount: 2, production: { executionMode: "vendor", vendorGroup: "Lamination", costType: "per_piece", costAmount: 1 } }] });
  return [{ Item: "Visiting Card", Quantity: 500, Rate: 4, priceChoice: { values: {}, addons: { o1: ["m1"] }, baseRate: 2 } }];
}

test("enquiries and orders have their own numbers", async () => {
  const a = await enquiry(), b = await enquiry();
  expect([a.Enquiry_Number, b.Enquiry_Number]).toEqual([1, 2]);
  expect(a.Order_Number).toBeUndefined();
  expect(a.stage).toBe("enquiry");
  const { data } = await make({ orderNote: "Direct order" });
  expect(data.orderNumber).toBe(1);
  expect(data.result).toMatchObject({ stage: "new_design" });
  expect(data.result.Enquiry_Number).toBeUndefined();
});

test("converting keeps the enquiry number and both dates", async () => {
  const e = await enquiry();
  await Orders.collection.updateOne({ _id: e._id }, { $set: { enquiryDate: new Date("2026-12-01"), createdAt: new Date("2026-12-01") } });
  const o = await confirmEnquiry("E-1", { user: "Sai" });
  expect(o).toMatchObject({ Order_Number: 1, Enquiry_Number: 1, stage: "new_design", confirmedBy: "Sai", createdBy: "Asha" });
  expect(o.enquiryDate).toEqual(new Date("2026-12-01"));
  expect(o.createdAt.getTime()).toBeGreaterThan(Date.now() - 60000);
  expect(o.Status.map((s) => s.Task)).toEqual(["Enquiry", "Design"]);
  await expect(confirmEnquiry(e._id)).rejects.toThrow("already order 1");
});

test("converting twice at once gives one order number", async () => {
  const e = await enquiry();
  await Promise.allSettled([confirmEnquiry(e._id), confirmEnquiry(e._id)]);
  expect(await Orders.countDocuments({ Order_Number: { $gt: 0 } })).toBe(1);
  expect(await ProductionJob.countDocuments()).toBe(1);
});

test("New Order can be filled from an enquiry", async () => {
  const e = await enquiry();
  const { status, data } = await make({ enquiryId: String(e._id), orderNote: "500 cards, matte" });
  expect(status).toBe(200);
  expect(data.result).toMatchObject({ Order_Number: 1, Enquiry_Number: 1, orderNote: "500 cards, matte", stage: "new_design" });
  expect(await Orders.countDocuments()).toBe(1);
  expect((await make({ enquiryId: String(e._id) })).status).toBe(409);
});

test("assigning, quoting and losing keep it an enquiry; starting work makes the order", async () => {
  await Users.create({ User_uuid: "u1", User_name: "Meena", User_group: "Office User", Password: "x", Amount: 0, Mobile_number: "9000000002" });
  const e = await enquiry();
  await assignOrderToUser({ orderId: String(e._id), userName: "Meena", assignedBy: "Sai" });
  await updateOrderStage({ orderId: e._id, stage: "quoted" });
  let now = await Orders.findById(e._id).lean();
  expect(now).toMatchObject({ stage: "quoted" });
  expect(now.Order_Number).toBeUndefined();
  expect(now.Status[0]).toMatchObject({ Task: "Enquiry", Assigned: "Meena" });
  await loseEnquiry(e._id, { reason: "Price" });
  await expect(confirmEnquiry(e._id)).rejects.toThrow("closed");
  await reopenEnquiry(e._id);
  await updateOrderStage({ orderId: e._id, stage: "print", user: "Meena" });
  now = await Orders.findById(e._id).lean();
  expect(now).toMatchObject({ Order_Number: 1, stage: "print", confirmedBy: "Meena" });
});

test("every item and add-on is a job, and Confirm posts the vendor's bill", async () => {
  const Lines = await lamination();
  const { data } = await make({ Items: Lines });
  let jobs = await ordersJobs(data.result.Order_uuid);
  expect(jobs.map((j) => [j.job_number, j.vendor_name, j.status, j.estimatedCost])).toEqual([[1, "Shine", "sent", 500], [2, "SK Digital", "sent", 0]]);
  expect(await Transaction.countDocuments()).toBe(0);
  await expect(confirmJobCost(jobs[0].job_uuid, { amount: 480 })).rejects.toThrow("done first");
  await updateServiceWork({ orderId: data.result.Order_uuid, workRowId: data.result.workRows[0].workRowId, done: true, user: "Asha" });
  await confirmJobCost(jobs[0].job_uuid, { amount: 480, user: "Sai" });
  const bills = await Transaction.find().lean();
  expect(bills).toHaveLength(1);
  expect(bills[0]).toMatchObject({ Total_Credit: 480, Order_uuid: data.result.Order_uuid });
  expect(JSON.stringify(bills[0])).toContain("J-1, Order 1");
  await expect(confirmJobCost(jobs[0].job_uuid, { amount: 480 })).rejects.toThrow("already confirmed");
  await expect(updateServiceWork({ orderId: data.result.Order_uuid, workRowId: data.result.workRows[0].workRowId, vendorUuid: "Shine" })).rejects.toThrow("already in");
  // Our own shop: recorded, not owed.
  await updateJob(jobs[1].job_uuid, { done: true });
  await confirmJobCost(jobs[1].job_uuid, { amount: 100 });
  expect(await Transaction.countDocuments()).toBe(1);
});

test("several vendors in the group: staff choose; delivery finishes the rest", async () => {
  const { data } = await make({ Items: await lamination(["Shine", "Gloss"]) });
  let jobs = await ordersJobs(data.result.Order_uuid);
  expect(jobs[0]).toMatchObject({ vendor_name: "", status: "draft" });
  await updateJob(jobs[0].job_uuid, { vendorUuid: "Gloss" });
  await updateOrderStage({ orderId: data.orderId, stage: "delivered", user: "Sai" });
  jobs = await ordersJobs(data.result.Order_uuid);
  expect(jobs.map((j) => [j.vendor_name, j.status, j.doneBy])).toEqual([["Gloss", "completed", "Sai"], ["SK Digital", "completed", "Sai"]]);
  expect((await Orders.findById(data.orderId).lean()).workRows[0].status).toBe("done");
});

test("cancelling the order cancels its open jobs", async () => {
  const { data } = await make({ orderNote: "Banner" });
  await updateOrderStage({ orderId: data.orderId, stage: "cancelled" });
  expect((await ordersJobs(data.result.Order_uuid)).map((j) => j.status)).toEqual(["cancelled"]);
});

test("the old order number index is replaced", async () => {
  await Orders.collection.dropIndexes();
  await Orders.collection.createIndex({ Order_Number: 1 }, { unique: true });
  await ensureOrderNumberIndex();
  await ensureOrderNumberIndex();
  const found = (await Orders.collection.indexes()).filter((i) => i.key.Order_Number);
  expect(found.map((i) => i.name)).toEqual(["Order_Number_issued"]);
  await enquiry(); await enquiry();
  await make({ orderNote: "x" });
  await expect(Orders.collection.insertOne({ Order_uuid: "dup", Order_Number: 1 })).rejects.toThrow("E11000");
});

test("ticked work steps become the jobs; nothing ticked by hand means the usual ones", async () => {
  await require("../../src/services/starterItemGroups").addStarterWorkItems();
  await VendorMaster.create({ Vendor_uuid: "FX", Vendor_name: "Flex Press", Vendor_groups: ["Printing"] });
  const names = (o) => o.workRows.map((r) => [r.itemName, r.assignedVendorName]);
  const banner = { Item: "Flex Banner with Fitting", Quantity: 2, Rate: 100 };
  const all = (await make({ Items: [banner] })).data.result;
  expect(names(all)).toEqual([["Design", "SK Digital"], ["Printing", "Flex Press"], ["Frame", "SK Digital"], ["Fitting", "SK Digital"]]);
  expect((await ordersJobs(all.Order_uuid)).map((j) => j.work_name)).toEqual(["Design", "Printing", "Frame", "Fitting"].map((s) => `Flex Banner with Fitting: ${s}`));
  const own = (await make({ Items: [{ ...banner, steps: ["Fitting"] }] })).data.result;
  expect(own.Items[0].steps).toEqual(["Fitting"]);
  expect((await ordersJobs(own.Order_uuid)).map((j) => [j.job_number, j.work_name])).toEqual([[5, "Flex Banner with Fitting: Fitting"]]);
});

test("work lists are cleaned, and ticks survive a save from another screen", () => {
  const { cleanWorkSteps, keepTicks } = require("../../src/utils/workSteps");
  expect(cleanWorkSteps(["Design", "design", "", { name: "Frame", costType: "flat", costAmount: 80 }])).toMatchObject([{ name: "Design", vendorGroup: "Designing" }, { name: "Frame", vendorGroup: "Framing", costAmount: 80 }]);
  expect(keepTicks([{ Item: "A" }, { Item: "A" }], [{ Item: "a", steps: ["Printing"] }])).toEqual([{ Item: "A", steps: ["Printing"] }, { Item: "A" }]);
});

test("the dashboard follows enquiry to payment and says who did the work", async () => {
  const { flowSummary } = require("../../src/services/orderFlowService");
  for (const [i, name] of ["Asha", "Meena"].entries()) await Users.create({ User_uuid: name, User_name: name, User_group: "Office User", Password: "x", Amount: 0, Mobile_number: `900000001${i}` });
  const e = await enquiry(); await enquiry();
  await assignOrderToUser({ orderId: String(e._id), userName: "Meena" });
  await loseEnquiry(e._id, { user: "Asha" }); await reopenEnquiry(e._id, { user: "Asha" });
  await Orders.collection.updateOne({ _id: e._id }, { $set: { enquiryDate: new Date(Date.now() - 4 * 86400000) } });
  await confirmEnquiry(e._id, { user: "Asha" });
  await updateOrderStage({ orderId: e._id, stage: "print", user: "Asha" });
  let s = await flowSummary({ accounts: true, team: true });
  expect(s.enquiries).toEqual({ open: 1, taken: 2, converted: 1, lost: 0, avgDays: 4 });
  expect(s.orders).toMatchObject({ open: 1 });
  expect(s.orders.groups.find((g) => g.id === "print").count).toBe(1);
  expect(s.jobs.open.map((j) => [j.number, j.orderNumber, j.customerName])).toEqual([["J-1", 1, "Ravi"]]);
  expect(s.team.find((t) => t.name === "Meena")).toMatchObject({ enquiries: 1, converted: 1, steps: 1, onTime: 100 });
  expect(s.team.find((t) => t.name === "Asha")).toMatchObject({ enquiries: 1, orders: 1 });
  await updateOrderStage({ orderId: e._id, stage: "delivered", user: "Asha" });
  await Orders.updateOne({ _id: e._id }, { $set: { Items: [{ Item: "Card", Quantity: 1, Rate: 900, Amount: 900 }] } });
  s = await flowSummary({ accounts: true, userName: "asha" });
  expect(s.collect).toMatchObject({ count: 1, amount: 900 });
  expect(s.orders).toMatchObject({ delivered: 1, deliveredRows: [{ orderId: String(e._id), number: 1, customerName: "Ravi", deliveredAt: expect.any(Date) }] });
  expect(s.team.map((t) => t.name)).toEqual(["Asha"]);
  expect((await flowSummary({ accounts: false })).collect).toBeNull();
});

test("every vendor bill is posted, not only the first", async () => {
  const VendorLedger = require("../../src/repositories/vendorLedger");
  await VendorLedger.init();
  const Items = await lamination();
  for (let i = 0; i < 2; i += 1) {
    const { data } = await make({ Items });
    const [job] = (await ordersJobs(data.result.Order_uuid)).filter((j) => /Lamination/.test(j.work_name));
    await updateJob(job.job_uuid, { done: true });
    await confirmJobCost(job.job_uuid, { amount: 100 });
  }
  expect(await VendorLedger.countDocuments({ amount: 100 })).toBe(2);
});

test("an order moves to the step of its next job, also when that is an add-on with a choice", async () => {
  const { data } = await make({ Items: await lamination() });
  const jobs = await ordersJobs(data.result.Order_uuid);
  await updateJob(jobs.find((j) => !/Lamination/.test(j.work_name)).job_uuid, { done: true, vendorUuid: "Shine" });
  const stage = async () => (await Orders.findOne({ Order_uuid: data.result.Order_uuid }).lean()).stage;
  expect(await stage()).toBe("bind_packing");
  await updateJob(jobs.find((j) => /Lamination/.test(j.work_name)).job_uuid, { done: true });
  expect(await stage()).toBe("ready");
});
