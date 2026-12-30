// Create Ledger. Anyone who may add a customer may add parties and our own cash
// and bank accounts; other ledgers need an admin or the right to edit ledger groups.
const express = require("express");
const { z } = require("zod");
const { requireAuth } = require("../middleware/auth");
const { loadPermissions } = require("../middleware/requirePermission");
const { validate } = require("../middleware/validate");
const asyncHandler = require("../utils/asyncHandler");
const { tierFor } = require("../utils/roleHierarchy");
const AppError = require("../utils/AppError");
const ledgers = require("../services/ledgerService");

const router = express.Router();
router.use(requireAuth);

const short = z.string().trim().max(300);
const create = z.object({
  Ledger_name: z.string().trim().min(2, "The name needs at least 2 letters.").max(80),
  Ledger_group_uuid: z.string().trim().min(1, "Choose the group it goes under.").max(80),
  Alias: short.optional(), Customer_group: short.optional(),
  Mobile_number: z.string().trim().regex(/^(\d{10})?$/, "The mobile number has 10 digits.").optional(),
  Email: z.union([z.literal(""), z.string().trim().email("Check the email address.")]).optional(),
  PartyRoles: z.array(z.enum(["customer", "vendor"])).max(2).optional(),
  Capabilities: z.array(z.enum(["design", "print", "postprint", "delivery"])).max(4).optional(),
  Tags: z.array(z.string().trim().max(50)).max(30).optional(),
  Address: short.optional(), State: short.optional(), Pincode: short.optional(), GSTIN: short.optional(), PAN: short.optional(),
  Bank: z.object({ Account_number: short, Ifsc: short, Bank_name: short, Branch: short }).partial().strict().optional(),
  Opening_balance: z.number().min(0).max(1e12).optional(), Opening_balance_type: z.enum(["debit", "credit"]).optional(),
  Opening_balance_date: z.union([z.literal(""), z.string().date("Check the date of the opening balance.")]).optional(),
}).strict();

const rights = async (req) => {
  if (tierFor(req.user?.userGroup || req.user?.User_group) >= 4) return { mayAddAccounts: true, mayPost: true };
  const p = await loadPermissions(req);
  return { mayAddAccounts: p.canViewAccounts !== false && p.canEditLedgerGroups === true, mayPost: p.canPostTransactions !== false };
};

router.get("/form", asyncHandler(async (req, res) => {
  const may = await rights(req);
  res.json({ success: true, result: { ...await ledgers.form(may), may_post_opening_balance: may.mayPost } });
}));

router.post("/", validate({ body: create }), asyncHandler(async (req, res) => {
  const may = await rights(req);
  if (req.body.Opening_balance > 0 && !may.mayPost) throw new AppError("You may not enter an opening balance. Save the ledger without it.", 403);
  res.status(201).json({ success: true, result: await ledgers.create(req.body, req.user, may) });
}));

module.exports = router;
