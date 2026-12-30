// Three numbers, each with its own series:
//   E-12  an enquiry, given when it is saved
//   45    an order, given only when the customer confirms (used in accounts)
//   J-78  a job, given to every item and add-on of an order
// Enquiries and orders are kept together in Orders. One without an
// Order_Number is still an enquiry.

const HAS_ORDER_NUMBER = Object.freeze({ Order_Number: { $gt: 0 } });
const isEnquiry = (order) => Boolean(order) && !(Number(order.Order_Number) > 0);
const enquiryLabel = (order) => (order?.Enquiry_Number ? `E-${order.Enquiry_Number}` : "");
/** What staff see for this enquiry or order: 45, or "E-12" while it is an enquiry. */
const orderLabel = (order) => (isEnquiry(order) ? enquiryLabel(order) || null : Number(order?.Order_Number) || null);

// An enquiry can be quoted, approved or lost and is still an enquiry. Any other
// stage means work has started, so it needs an order number.
const ENQUIRY_STAGES = new Set(["enquiry", "quoted", "approved", "lost", "cancelled"]);
const ENQUIRY_TASKS = new Set(["enquiry", "enquiries", "inquiry", "lead", "quoted", "quotation", "approved", "lost", "cancel", "cancelled", "canceled"]);
const isEnquiryTask = (task) => ENQUIRY_TASKS.has(String(task || "").trim().toLowerCase());

module.exports = { HAS_ORDER_NUMBER, ENQUIRY_STAGES, isEnquiry, isEnquiryTask, enquiryLabel, orderLabel };
