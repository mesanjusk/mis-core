const mongoose = require("mongoose");
const { v4: uuid } = require("uuid");
const { NATURES, BALANCES, STATEMENTS, SECTIONS, MODES, nameKey } = require("../constants/ledgerGroups");

/**
 * One group of a company's chart of accounts. Ledgers point at it with
 * Ledger_group_uuid. Balances are never kept here: they are added up from the
 * ledgers (services/ledgerGroupLedgerService).
 *
 * The id starts with "lg_" on purpose. A journal line only accepts a plain
 * uuid (repositories/transaction), so nothing can be posted to a group.
 */
const LedgerGroupSchema = new mongoose.Schema(
  {
    group_uuid: { type: String, default: () => `lg_${uuid()}`, immutable: true },
    company_uuid: { type: String, required: true, immutable: true },
    group_code: { type: String, required: true, immutable: true, trim: true, uppercase: true, maxlength: 40 },
    group_name: { type: String, required: true, trim: true, maxlength: 80 },
    // Capitals and spaces do not make another name.
    group_name_key: { type: String, required: true },
    alias: { type: String, default: "", trim: true, maxlength: 80 },
    // null: a primary group.
    parent_group_uuid: { type: String, default: null },
    // Kept on every group so they can be searched; always worked out from the
    // parent by services/ledgerGroupService, never typed in.
    account_nature: { type: String, enum: NATURES, required: true },
    normal_balance: { type: String, enum: BALANCES, required: true },
    financial_statement: { type: String, enum: STATEMENTS, required: true },
    reporting_section: { type: String, enum: SECTIONS, required: true },
    affects_gross_profit: { type: Boolean, default: false },
    balance_based_presentation: { type: Boolean, default: false },
    classification_mode: { type: String, enum: MODES, default: "INHERIT" },
    is_system_defined: { type: Boolean, default: false, immutable: true },
    is_active: { type: Boolean, default: true },
    display_order: { type: Number, default: 0 },
    description: { type: String, default: "", trim: true, maxlength: 300 },
    created_by: { type: String, default: "" },
    updated_by: { type: String, default: "" },
  },
  { timestamps: { createdAt: "created_at", updatedAt: "updated_at" }, collection: "ledger_groups" }
);

LedgerGroupSchema.pre("validate", function (next) {
  this.group_name = String(this.group_name || "").trim().replace(/\s+/g, " ");
  this.group_name_key = nameKey(this.group_name);
  if (this.parent_group_uuid && this.parent_group_uuid === this.group_uuid) return next(new Error("A group cannot be under itself."));
  return next();
});

LedgerGroupSchema.index({ group_uuid: 1 }, { unique: true });
LedgerGroupSchema.index({ company_uuid: 1, group_code: 1 }, { unique: true });
LedgerGroupSchema.index({ company_uuid: 1, group_name_key: 1 }, { unique: true });
LedgerGroupSchema.index({ company_uuid: 1, parent_group_uuid: 1, display_order: 1 });
LedgerGroupSchema.index({ company_uuid: 1, account_nature: 1 });
LedgerGroupSchema.index({ company_uuid: 1, is_active: 1 });
LedgerGroupSchema.index({ company_uuid: 1, is_system_defined: 1 });

module.exports = mongoose.model("LedgerGroup", LedgerGroupSchema);
