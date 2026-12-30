// The Master Lists screen. Changes and deletes by an admin wait for the super
// admin (constants/masterLists.js, approvalRules).
const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { requireAdminOrOwner } = require("../middleware/authorize");
const lists = require("../services/masterListsService");
const { LISTS } = require("../constants/masterLists");
const logger = require("../utils/logger");

const router = express.Router();
router.use(requireAuth);

const route = (work) => async (req, res) => {
  try { res.json({ success: true, result: await work(req) }); } catch (err) {
    if (!err.statusCode) logger.error({ err }, "Master list request failed");
    res.status(err.statusCode || 500).json({ success: false, message: err.statusCode ? err.message : "This did not work. Please try again.", ...(err.inUse ? { inUse: true } : {}) });
  }
};

// Names only, for the dropdowns of every signed-in user.
router.get("/names/:kind", route(async (req) => {
  if (!["vendor-services", "item-work", "units"].includes(req.params.kind)) throw Object.assign(new Error("This list was not found."), { statusCode: 404 });
  const rows = await require("../repositories/listEntry").find({ list: req.params.kind }).sort({ _id: 1 }).select("name").lean();
  return rows.map((r) => r.name);
}));

router.use(requireAdminOrOwner);
router.get("/", route(() => lists.overview()));
router.get("/:kind", route((req) => lists.read(req.params.kind)));
router.post("/:kind", route((req) => lists.add(req.params.kind, req.body || {}, req.user)));
router.put("/:kind/:id", route((req) => lists.change(req.params.kind, req.params.id, req.body || {}, req.user)));
router.delete("/:kind/:id", route((req) => lists.remove(req.params.kind, req.params.id, typeof req.query.moveTo === "string" ? req.query.moveTo : "")));

module.exports = router;
module.exports.KINDS = Object.keys(LISTS);
