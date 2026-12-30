const mongoose = require('mongoose');

const Payment_modeSchema=new mongoose.Schema({
    Payment_mode_uuid: { type: String },
    Payment_name: { type: String, required: true },
    // The ledger account it is posted to. Empty: decided by its name.
    postsTo: { type: String, enum: ['', 'Cash', 'Bank', 'UPI'], default: '' },
 })

// Indexes for payment mode lookups
Payment_modeSchema.index({ Payment_name: 1 });
Payment_modeSchema.index({ Payment_mode_uuid: 1 });

 const Payment_mode = mongoose.model("Payment_mode", Payment_modeSchema);

module.exports = Payment_mode;
