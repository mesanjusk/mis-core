const mongoose = require("mongoose");

// Short lists that staff look after on the Master Lists screen and that have no
// collection of their own: account groups, vendor services, item work, units.
const ListEntrySchema = new mongoose.Schema(
  {
    list: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    nameKey: { type: String, required: true },
    // A fixed daily task that is finished by a photo of the Day Book page.
    dayBook: { type: Boolean },
    // The name it was first saved with, so code that suggests "Designing" still
    // finds it after staff call it something else.
    was: { type: String, default: "", trim: true },
  },
  { timestamps: true, collection: "list_entries" }
);

ListEntrySchema.pre("validate", function (next) {
  this.nameKey = String(this.name || "").trim().toLowerCase();
  next();
});
ListEntrySchema.index({ list: 1, nameKey: 1 }, { unique: true });

module.exports = mongoose.model("ListEntry", ListEntrySchema);
