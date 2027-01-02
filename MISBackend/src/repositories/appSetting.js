const mongoose = require('mongoose');

const appSettingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, trim: true },
    value: { type: mongoose.Schema.Types.Mixed, default: {} },
    description: { type: String, default: '' },
  },
  { timestamps: true, collection: 'app_settings' }
);

appSettingSchema.statics.getSetting = async function (key, fallback = null) {
  const existing = await this.findOne({ key }).lean();
  return existing ? existing.value : fallback;
};

appSettingSchema.statics.upsertSetting = async function ({ key, value, description = '' }) {
  const updated = await this.findOneAndUpdate(
    { key },
    { $set: { value, description } },
    { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true }
  );
  return updated;
};

const AppSetting = mongoose.model('AppSetting', appSettingSchema);
module.exports = { AppSetting };
