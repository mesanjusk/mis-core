// Shapes of the ledger group requests. Unknown fields are refused: a company, a
// system flag or a worked-out classification is never taken from the browser.
const { z } = require("zod");
const { NATURES, STATEMENTS, SECTIONS, MODES } = require("../constants/ledgerGroups");

const line = (max) => z.string().max(max).transform((v) => v.replace(/[\u0000-\u001f<>{}]/g, " ").replace(/\s+/g, " ").trim());
const name = line(80).refine((v) => v.length > 0, "Group name is required");
const id = z.string().regex(/^lg_[0-9a-f-]{32,36}$/, "This is not a ledger group");
const flag = z.enum(["true", "false"]).transform((v) => v === "true");

const fields = {
  alias: line(80),
  description: line(300),
  display_order: z.number().int().min(0).max(1000000),
  classification_mode: z.enum(MODES),
  // Only for RECLASSIFY; otherwise the parent decides.
  account_nature: z.enum(NATURES),
  reporting_section: z.enum(SECTIONS),
};

const create = z.object({
  group_name: name,
  parent_group_id: id,
  group_code: z.string().trim().max(40).regex(/^([A-Za-z0-9][A-Za-z0-9-]*)?$/, "Use letters, digits and -").optional(),
  is_active: z.boolean().optional(),
  ...z.object(fields).partial().shape,
}).strict();
const update = z.object({ group_name: name, parent_group_id: id.nullable(), ...fields }).partial().strict();
const status = z.object({ is_active: z.boolean() }).strict();
const assign = z.object({ ledger_group_id: id }).strict();
const list = z.object({
  search: z.string().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(50),
  sort_by: z.enum(["group_code", "group_name", "alias", "account_nature", "normal_balance", "financial_statement", "display_order", "is_active", "created_at"]).default("group_code"),
  sort_order: z.enum(["asc", "desc"]).default("asc"),
  parent_group_id: id.optional(),
  account_nature: z.enum(NATURES).optional(),
  financial_statement: z.enum(STATEMENTS).optional(),
  group_type: z.enum(["primary", "subgroup"]).optional(),
  origin: z.enum(["system", "custom"]).optional(),
  is_active: flag.optional(),
});
const tree = z.object({ active_only: flag.optional() });
const dropdown = z.object({ under: z.string().max(40).optional(), include_inactive: flag.optional() });

module.exports = { create, update, status, assign, list, tree, dropdown };
