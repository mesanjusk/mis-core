const mongoose = require("mongoose");

// An admin's edit waiting for the super admin. The request itself is kept and
// sent again when it is approved (services/editApprovalService.js).
const ChangeRequestSchema = new mongoose.Schema({
  status: { type: String, enum: ["pending", "applying", "approved", "rejected", "failed"], default: "pending" },
  method: { type: String, required: true },
  url: { type: String, required: true },
  body: { type: mongoose.Schema.Types.Mixed, default: null },
  // Edits made by one Save are approved together (bill + order).
  group: { type: String, default: "" },
  what: { type: String, default: "" },
  name: { type: String, default: "" },
  // [{ field, from, to }] for the super admin to read.
  changes: { type: [mongoose.Schema.Types.Mixed], default: [] },
  askedBy: { type: String, default: "" },
  askedById: { type: String, default: "" },
  decidedBy: { type: String, default: "" },
  decidedAt: { type: Date, default: null },
  note: { type: String, default: "" },
}, { timestamps: true, collection: "change_requests", minimize: false });

ChangeRequestSchema.index({ status: 1, createdAt: -1 });
ChangeRequestSchema.index({ askedById: 1, createdAt: -1 });

module.exports = mongoose.model("ChangeRequest", ChangeRequestSchema);
