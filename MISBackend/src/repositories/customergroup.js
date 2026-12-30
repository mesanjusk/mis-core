const mongoose = require('mongoose');

const CustomergroupSchema=new mongoose.Schema({
    Customer_group_uuid: {type: String},
    Customer_group: { type: String, required: true },
    // What the group is for, so it can be renamed. Empty: decided by its name.
    // See utils/listMeanings.
    purpose: { type: String, enum: ['', 'none', 'regular', 'payable', 'bank', 'office_vendor'], default: '' },
    // Ledger group of its parties. Empty: decided by what the group is for
    // (services/ledgerGroupLedgerService).
    Ledger_group_uuid: { type: String, default: '' },
 })

// Indexes for group queries
CustomergroupSchema.index({ Customer_group: 1 });
CustomergroupSchema.index({ Customer_group_uuid: 1 });

 const Customergroup = mongoose.model("Customergroup", CustomergroupSchema);

module.exports = Customergroup;
