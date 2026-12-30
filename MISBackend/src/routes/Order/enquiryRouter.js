"use strict";
// Enquiries: convert to an order, mark lost, open again. Jobs: who does them,
// done, and Confirm, which posts the vendor's bill.
const express = require("express");
const router = express.Router();
const Orders = require("../../repositories/order");
const Customers = require("../../repositories/customer");
const { confirmEnquiry, loseEnquiry, reopenEnquiry } = require("../../services/enquiryService");
const { confirmJobCost, ordersJobs, updateJob } = require("../../services/orderJobService");
const { flowSummary } = require("../../services/orderFlowService");
const { waitingFor } = require("../../services/editApprovalService");
const { tierFor } = require("../../utils/roleHierarchy");
const { loadPermissions, requirePermission } = require("../../middleware/requirePermission");
const { enquiryLabel } = require("../../utils/orderNumbers");
const logger = require("../../utils/logger");

const user = (req) => req.user?.userName || "";
const route = (what, run) => async (req, res) => {
  try {
    return res.json({ success: true, ...await run(req) });
  } catch (error) {
    if (!error.statusCode) logger.error({ err: error }, `${what} error`);
    return res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : `${what} did not work. Please try again.` });
  }
};

// The dashboard. Money only for people who may see accounts; everyone's
// performance only for managers and above, else one's own.
router.get("/flow/summary", route("Dashboard", async (req) => {
  const tier = tierFor(req.user?.userGroup);
  const accounts = tier >= 4 || (await loadPermissions(req)).canViewAccounts !== false;
  const [result, approvals] = await Promise.all([flowSummary({ days: req.query.days, accounts, team: tier >= 3, userName: user(req) }), waitingFor(req.user)]);
  return { result: { ...result, approvals } };
}));

// Open enquiries, for "from enquiry" on the New Order screen.
router.get("/enquiries", route("Enquiries", async (req) => {
  const closed = req.query.closed === "1";
  const rows = await Orders.find({ Enquiry_Number: { $gt: 0 }, Order_Number: { $not: { $gt: 0 } }, stage: closed ? { $in: ["lost", "cancelled"] } : { $nin: ["lost", "cancelled"] } })
    .select("Order_uuid Enquiry_Number enquiryDate Customer_uuid orderNote Items.Item Items.Quantity stage Status source lostReason").sort({ Enquiry_Number: -1 }).limit(500).lean();
  const customers = await Customers.find({ Customer_uuid: { $in: rows.map((r) => r.Customer_uuid) } }).select("Customer_uuid Customer_name Mobile_number").lean();
  const byUuid = new Map(customers.map((c) => [c.Customer_uuid, c]));
  return { result: rows.map((r) => {
    const customer = byUuid.get(r.Customer_uuid), assigned = r.Status?.[r.Status.length - 1]?.Assigned;
    return {
      orderId: String(r._id), orderUuid: r.Order_uuid, number: enquiryLabel(r), date: r.enquiryDate, stage: r.stage, fromWebsite: r.source === "website", lostReason: r.lostReason || "",
      customerUuid: r.Customer_uuid, customerName: customer?.Customer_name || "", mobile: customer?.Mobile_number || "",
      details: (r.Items || []).map((i) => `${i.Item}${i.Quantity ? ` x ${i.Quantity}` : ""}`).join(", ") || r.orderNote || "", assignedTo: assigned && assigned !== "None" ? assigned : "",
    };
  }) };
}));

router.post("/:id/confirm", requirePermission("canCreateOrders"), route("Convert to order", async (req) => ({ result: await confirmEnquiry(req.params.id, { user: user(req) }) })));
router.post("/:id/lost", route("Mark lost", async (req) => ({ result: await loseEnquiry(req.params.id, { user: user(req), reason: req.body?.reason }) })));
router.post("/:id/reopen", route("Open again", async (req) => ({ result: await reopenEnquiry(req.params.id, { user: user(req) }) })));

router.get("/jobs/of/:orderUuid", route("Jobs", async (req) => ({ result: await ordersJobs(String(req.params.orderUuid)) })));
router.patch("/jobs/:jobUuid", route("Job", async (req) => ({ result: await updateJob(req.params.jobUuid, { vendorUuid: req.body?.vendorUuid, done: req.body?.done, user: user(req) }) })));
router.post("/jobs/:jobUuid/confirm-cost", requirePermission("canViewAccounts"), route("Confirm bill", async (req) => ({ result: await confirmJobCost(req.params.jobUuid, { amount: req.body?.amount, user: user(req) }) })));

// Correcting a confirmed amount is an edit (services/editApprovalService.js).
router.patch("/jobs/:jobUuid/cost", requirePermission("canEditTransactions"), route("Correct bill", async (req) => ({ result: await confirmJobCost(req.params.jobUuid, { amount: req.body?.amount, user: user(req), correct: true }) })));

module.exports = router;
