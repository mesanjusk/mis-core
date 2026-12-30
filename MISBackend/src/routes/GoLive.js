// Admin > Test and go live. Everyone's work depends on it, so only a super admin changes it.
const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { requireAdminOrOwner } = require("../middleware/authorize");
const { levelOf } = require("../services/editApprovalService");
const goLive = require("../services/goLiveService");
const samples = require("../services/sampleDataService");
const logger = require("../utils/logger");

const router = express.Router();
router.use(requireAuth, requireAdminOrOwner);

const route = (run) => async (req, res) => {
  try {
    if (req.method !== "GET" && await levelOf(req.user) !== "super") return res.status(403).json({ success: false, message: "Only the super admin can do this." });
    await run(req);
    res.json({ success: true, result: { ...await goLive.status(), canChange: await levelOf(req.user) === "super" } });
  } catch (err) {
    if (!err.statusCode) logger.error({ err }, "[go-live]");
    if (!res.headersSent) res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : "This did not work. Please try again." });
  }
};

router.get("/", route(async () => {}));
router.post("/samples", route((req) => samples.addSamples(req.user?.userName)));
router.post("/samples/remove", route(() => samples.removeSamples()));
router.post("/drive", route(() => goLive.setupDrive()));
router.post("/whatsapp", route((req) => goLive.setWhatsApp(req.body || {})));
router.post("/", route(async (req) => {
  await goLive.requestGoLive(req.body || {}, req.user?.userName);
  // The host starts the server again; the clearing runs then (goLiveService.start).
  setTimeout(() => process.exit(1), 1500).unref();
}));

module.exports = router;
