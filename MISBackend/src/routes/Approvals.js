// The super admin approves or rejects the edits admins asked for.
const express = require("express");
const router = express.Router();
const { requireAuth } = require("../middleware/auth");
const logger = require("../utils/logger");
const approvals = require("../services/editApprovalService");

router.use(requireAuth);

const route = (run) => async (req, res) => {
  try { return res.json({ success: true, ...await run(req) }); } catch (error) {
    if (!error.statusCode) logger.error({ err: error }, "Approvals error");
    return res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : "Something went wrong. Please try again." });
  }
};

/** Sends an approved edit to this same server, signed in as the super admin. */
const sender = (req) => async ({ method, url, body }) => {
  const answer = await fetch(`http://127.0.0.1:${req.socket.localPort}${url}`, {
    method, headers: { authorization: req.headers.authorization, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined,
  });
  const data = await answer.json().catch(() => ({}));
  return { ok: answer.ok && data.success !== false && !data.pendingApproval, message: data.message || data.error || "" };
};

router.get("/", route(async (req) => ({ result: await approvals.listRequests(req.user, { status: req.query.status === "done" ? "done" : "pending" }), settings: await approvals.readSettings(req.user) })));
router.post("/settings", route(async (req) => ({ settings: await approvals.saveSettings(req.user, req.body || {}) })));
router.post("/:id/approve", route(async (req) => ({ result: await approvals.approve(req.params.id, req.user, sender(req)) })));
router.post("/:id/reject", route(async (req) => { await approvals.reject(req.params.id, req.user, req.body?.note); return {}; }));

module.exports = router;
