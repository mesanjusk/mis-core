// An enquiry becomes an order when the customer confirms it, or is lost.
const Orders = require("../repositories/order");
const { claimOrderNumber } = require("./orderNumberService");
const { startOrderWork } = require("./orderStartService");
const { buildDefaultDueDate } = require("./orderTaskService");
const { idToFilter } = require("../utils/orderHelpers");
const { isEnquiry } = require("../utils/orderNumbers");

const refuse = (statusCode, message) => Object.assign(new Error(message), { statusCode });

async function findEnquiry(id) {
  const filter = idToFilter(id);
  const order = filter && await Orders.findOne(filter).lean();
  if (!order) throw refuse(404, "Enquiry not found");
  return order;
}

/** Order number, order date, jobs and design file. The stage is left to the caller. */
async function giveOrderNumber(enquiry, { user = "", body = {} } = {}) {
  const claimed = await claimOrderNumber(enquiry, { user, dueDate: enquiry.dueDate || buildDefaultDueDate() });
  const order = await Orders.findById(enquiry._id).lean();
  if (claimed) await startOrderWork(order, { body, user });
  return order;
}

/** "Convert to order": everything already on the enquiry is kept. */
async function confirmEnquiry(id, { user = "", body = {} } = {}) {
  const enquiry = await findEnquiry(id);
  if (!isEnquiry(enquiry)) throw refuse(409, `This enquiry is already order ${enquiry.Order_Number}.`);
  if (["lost", "cancelled"].includes(enquiry.stage)) throw refuse(409, "This enquiry is closed. Open it again first.");
  const last = enquiry.Status?.[enquiry.Status.length - 1];
  const { updateOrderStage } = require("./orderLifecycleService");
  await updateOrderStage({
    orderId: enquiry._id, stage: "new_design", user, body,
    statusEntry: {
      Task: "Design", Assigned: last?.Assigned || "None", AssignedType: last?.AssignedType || "user", AssignedBy: user,
      Delivery_Date: enquiry.dueDate || buildDefaultDueDate(), CreatedAt: new Date(),
    },
  });
  return Orders.findById(enquiry._id).lean();
}

async function loseEnquiry(id, { user = "", reason = "" } = {}) {
  const enquiry = await findEnquiry(id);
  if (!isEnquiry(enquiry)) throw refuse(409, `This is order ${enquiry.Order_Number}. Cancel the order instead.`);
  const now = new Date(), last = enquiry.Status?.[enquiry.Status.length - 1];
  await Orders.updateOne({ _id: enquiry._id }, {
    $set: { stage: "lost", lostReason: String(reason || "").trim().slice(0, 200) },
    $push: {
      stageHistory: { stage: "lost", timestamp: now },
      Status: { Task: "Lost", Assigned: last?.Assigned || user || "None", AssignedBy: user, Delivery_Date: now, CreatedAt: now, Status_number: (enquiry.Status?.length || 0) + 1 },
    },
  });
  return Orders.findById(enquiry._id).lean();
}

/** A lost enquiry the customer came back for. */
async function reopenEnquiry(id, { user = "" } = {}) {
  const enquiry = await findEnquiry(id);
  if (!isEnquiry(enquiry) || !["lost", "cancelled"].includes(enquiry.stage)) throw refuse(409, "This enquiry is not closed.");
  const now = new Date(), last = enquiry.Status?.[enquiry.Status.length - 1];
  await Orders.updateOne({ _id: enquiry._id }, {
    $set: { stage: "enquiry", lostReason: "" },
    $push: {
      stageHistory: { stage: "enquiry", timestamp: now },
      Status: { Task: "Enquiry", Assigned: last?.Assigned || "None", AssignedBy: user, Delivery_Date: now, CreatedAt: now, Status_number: (enquiry.Status?.length || 0) + 1 },
    },
  });
  return Orders.findById(enquiry._id).lean();
}

module.exports = { findEnquiry, giveOrderNumber, confirmEnquiry, loseEnquiry, reopenEnquiry };
