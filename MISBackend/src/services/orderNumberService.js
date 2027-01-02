// Gives out enquiry and order numbers, and keeps order numbers unique while
// enquiries have none.
const Orders = require("../repositories/order");
const Counter = require("../repositories/counter");
const { HAS_ORDER_NUMBER } = require("../utils/orderNumbers");
const logger = require("../utils/logger");

async function nextOf(counterId, field) {
  const current = await Counter.findById(counterId).lean();
  if (!current?.seq) {
    const last = await Orders.findOne({ [field]: { $gt: 0 } }, { [field]: 1 }).sort({ [field]: -1 }).lean();
    await Counter.updateOne({ _id: counterId }, { $max: { seq: Number(last?.[field] || 0) } }, { upsert: true });
  }
  const counter = await Counter.findByIdAndUpdate(counterId, { $inc: { seq: 1 } }, { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true }).lean();
  return Number(counter?.seq || 1);
}

/** `wanted`: a number given by staff (Excel upload). The series then goes on after it. */
async function take(counterId, field, wanted) {
  if (!wanted) return nextOf(counterId, field);
  const last = await Orders.findOne({ [field]: { $gt: 0 } }, { [field]: 1 }).sort({ [field]: -1 }).lean();
  await Counter.updateOne({ _id: counterId }, { $max: { seq: Math.max(Number(last?.[field] || 0), wanted) } }, { upsert: true });
  return wanted;
}

const nextOrderNumber = (wanted = 0) => take("order_number", "Order_Number", wanted);
const nextEnquiryNumber = (wanted = 0) => take("enquiry_number", "Enquiry_Number", wanted);

/**
 * Turns an enquiry into an order: gives it the next order number and today as
 * the order date. The enquiry's own number and date stay with it.
 * Returns false when it already has an order number.
 */
async function claimOrderNumber(enquiry, { user = "", dueDate = null } = {}) {
  const fresh = await Orders.findOne({ _id: enquiry._id }).select("Order_Number createdAt enquiryDate dueDate").lean();
  if (!fresh || fresh.Order_Number > 0) return false;
  const number = await nextOrderNumber();
  const now = new Date();
  // createdAt is the order date everywhere in MIS; the driver is used because
  // Mongoose does not let createdAt change.
  const { matchedCount } = await Orders.collection.updateOne(
    { _id: fresh._id, Order_Number: { $not: { $gt: 0 } } },
    { $set: {
      Order_Number: number, createdAt: now, updatedAt: now, confirmedBy: String(user || ""),
      enquiryDate: fresh.enquiryDate || fresh.createdAt || now, dueDate: dueDate || fresh.dueDate || null,
    } }
  );
  return matchedCount > 0;
}

/**
 * The old index allowed one order without a number. Swap it for one that only
 * looks at records that have a number. Runs before the server takes requests.
 */
async function ensureOrderNumberIndex() {
  const { collection } = Orders;
  const present = await collection.indexes().catch((err) => {
    if (err.codeName === "NamespaceNotFound" || err.code === 26) return [];
    throw err;
  });
  const options = { unique: true, partialFilterExpression: { Order_Number: { $gt: 0 } } };
  const old = present.filter((i) => JSON.stringify(i.key) === '{"Order_Number":1}' && i.unique && !i.partialFilterExpression);
  // The new one first, so order numbers are never unprotected.
  try {
    await collection.createIndex({ Order_Number: 1 }, { ...options, name: "Order_Number_issued" });
  } catch (err) {
    // Older servers keep one index per field: drop, then add.
    if (!old.length || ![85, 86].includes(err.code)) throw err;
    for (const index of old.splice(0)) await collection.dropIndex(index.name);
    await collection.createIndex({ Order_Number: 1 }, { ...options, name: "Order_Number_issued" });
  }
  for (const index of old) {
    await collection.dropIndex(index.name);
    logger.info({ index: index.name }, "Order number index replaced");
  }
}

module.exports = { nextOrderNumber, nextEnquiryNumber, claimOrderNumber, ensureOrderNumberIndex, HAS_ORDER_NUMBER };
