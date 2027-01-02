const mongoose = require('mongoose');

/**
 * One row per thing saved with a save key (middleware/saveOnce.js), so the same
 * entry sent twice, as happens after the internet was away, is saved once.
 * Rows are only needed while a device may still send the entry again.
 */
const SavedRequestSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true }, // user id : save key
    state: { type: String, enum: ['saving', 'saved', 'unclear'], default: 'saving' },
    status: { type: Number, default: 0 },
    answer: { type: String, default: '' }, // the JSON that was sent back
    at: { type: Date, default: Date.now },
  },
  { versionKey: false, collection: 'saved_requests' }
);

SavedRequestSchema.index({ at: 1 }, { expireAfterSeconds: 60 * 24 * 60 * 60 });

module.exports = mongoose.models.SavedRequest || mongoose.model('SavedRequest', SavedRequestSchema);
