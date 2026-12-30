// The Ledger Group master. An admin's change or delete waits for the super
// admin like any other edit (services/editApprovalService).
const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { requirePermission } = require("../middleware/requirePermission");
const { validate } = require("../middleware/validate");
const asyncHandler = require("../utils/asyncHandler");
const { companyContext } = require("../services/companyContextService");
const groups = require("../services/ledgerGroupService");
const seeds = require("../services/ledgerGroupSeedService");
const ledgers = require("../services/ledgerGroupLedgerService");
const schemas = require("../validation/ledgerGroupSchemas");

const router = express.Router();
router.use(requireAuth, requirePermission("canViewAccounts"), requirePermission("canViewLedgerGroups"), companyContext);

// Changing the chart of accounts has to be granted; an account without the flag cannot.
const may = (flag) => requirePermission(flag, { denyByDefault: true });
const route = (work, status = 200) => asyncHandler(async (req, res) => { res.status(status).json({ success: true, result: await work(req) }); });
const co = (req) => req.companyUuid;

router.get("/", validate({ query: schemas.list }), asyncHandler(async (req, res) => {
  const { rows, pagination } = await groups.list(co(req), req.query);
  res.json({ success: true, result: rows, pagination });
}));
router.get("/tree", validate({ query: schemas.tree }), route((req) => groups.tree(co(req), { activeOnly: req.query.active_only })));
router.get("/dropdown", validate({ query: schemas.dropdown }), route((req) => groups.dropdown(co(req), { under: req.query.under, includeInactive: req.query.include_inactive })));

// Ledgers that have no group yet: what is certain, and what a person has to decide.
router.get("/ledger-mapping", route((req) => ledgers.mappingPlan(co(req))));
router.put("/ledger-mapping", may("canEditLedgerGroups"), route((req) => ledgers.applyMapping(co(req), req.user)));
router.patch("/ledgers/:ledgerId", may("canEditLedgerGroups"), validate({ body: schemas.assign }), route((req) => ledgers.assignLedger(co(req), req.params.ledgerId, req.body.ledger_group_id, req.user)));

// Both only add what is missing.
router.post("/initialize", may("canCreateLedgerGroups"), route((req) => seeds.initializeCompany(co(req), { actor: req.user })));
router.post("/extended-template", may("canCreateLedgerGroups"), route((req) => seeds.enableExtendedTemplate(co(req), { actor: req.user })));

router.get("/:id", route((req) => groups.get(co(req), req.params.id)));
router.get("/:id/children", route((req) => groups.children(co(req), req.params.id)));
router.get("/:id/ancestors", route((req) => groups.ancestors(co(req), req.params.id)));
router.get("/:id/descendants", route((req) => groups.descendants(co(req), req.params.id)));
router.post("/", may("canCreateLedgerGroups"), validate({ body: schemas.create }), route((req) => groups.create(co(req), req.body, req.user), 201));
router.put("/:id", may("canEditLedgerGroups"), validate({ body: schemas.update }), route((req) => groups.update(co(req), req.params.id, req.body, req.user)));
router.patch("/:id/status", may("canChangeLedgerGroupStatus"), validate({ body: schemas.status }), route((req) => groups.setStatus(co(req), req.params.id, req.body.is_active, req.user)));
router.delete("/:id", may("canDeleteLedgerGroups"), route((req) => groups.remove(co(req), req.params.id, req.user)));

module.exports = router;
