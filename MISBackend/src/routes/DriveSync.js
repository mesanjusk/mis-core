// Admin > Google Drive sync: enquiries, orders and jobs from the office's Google Drive folders.
const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { requireAdminOrOwner } = require("../middleware/authorize");
const { levelOf } = require("../services/editApprovalService");
const sync = require("../services/driveSync");
const logger = require("../utils/logger");

const router = express.Router();
router.use(requireAuth, requireAdminOrOwner);

const route = (run, { superOnly = false } = {}) => async (req, res) => {
  try {
    const isSuper = await levelOf(req.user) === "super";
    if (superOnly && !isSuper) return res.status(403).json({ success: false, message: "Only the super admin can do this." });
    await run(req);
    res.json({ success: true, result: { ...await sync.status({ read: req.query.read === "1" }), canChange: isSuper } });
  } catch (err) {
    if (!err.statusCode) logger.error({ err: String(err.message).slice(0, 300) }, "[drive-sync]");
    if (!res.headersSent) res.status(err.statusCode || 502).json({ success: false, message: err.statusCode ? err.message : "Google Drive did not answer. Please try again." });
  }
};

router.get("/", route(async () => {}));
router.post("/folders", route((req) => sync.setFolders(req.body || {}), { superOnly: true }));
router.post("/clients", route((req) => sync.setClients(req.body || {}), { superOnly: true }));
router.post("/choose", route((req) => sync.choose(req.body || {}, req.user?.userName)));
router.post("/start", route(() => sync.start(), { superOnly: true }));
router.post("/stop", route(() => sync.stop(), { superOnly: true }));

module.exports = router;
