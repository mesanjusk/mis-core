const mongoose = require("mongoose");

/**
 * Append-only history of the ledger groups, like transactionAudit: rows are only
 * ever added, so what a group was stays readable after it is deleted.
 */
const LedgerGroupAuditSchema = new mongoose.Schema(
  {
    company_uuid: { type: String, required: true },
    group_uuid: { type: String, default: "" },
    action: { type: String, required: true, enum: ["create", "edit", "status", "delete", "seed", "ledger", "map_ledgers"] },
    actor: { type: String, required: true },
    actor_id: { type: String, default: "" },
    before: { type: mongoose.Schema.Types.Mixed, default: null },
    after: { type: mongoose.Schema.Types.Mixed, default: null },
    at: { type: Date, default: Date.now },
  },
  { versionKey: false, collection: "ledger_group_audits" }
);

LedgerGroupAuditSchema.index({ company_uuid: 1, group_uuid: 1, at: -1 });

module.exports = mongoose.model("LedgerGroupAudit", LedgerGroupAuditSchema);
