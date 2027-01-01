const mongoose = require("mongoose");

// A file of the office's Drive folders and the enquiry or order it belongs to
// (services/driveSync). The Drive id stays the same when a file is moved or renamed.
const schema = new mongoose.Schema({
  driveFileId: { type: String, required: true, unique: true },
  orderUuid: { type: String, default: "", index: true },
  // What the file was called when it was linked; finds a copy of it in another folder.
  nameKey: { type: String, default: "", index: true },
  // The number MIS put in front of the name, and when it last failed to.
  prefix: { type: String, default: "" },
  renameFailedAt: { type: Date, default: null },
  // What the office answered: a customer, a new customer, an enquiry or order, or "not work".
  choice: { type: { type: String, enum: ["", "customer", "newCustomer", "entry", "skip"], default: "" }, value: { type: String, default: "" }, by: { type: String, default: "" } },
}, { timestamps: true, collection: "drive_work_files" });

module.exports = mongoose.model("DriveWorkFile", schema);
