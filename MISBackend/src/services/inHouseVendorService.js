// Work done in our own shop belongs to a vendor too, "SK Digital", so every
// service on an order has someone who does it. It is found by its In_house mark
// or its name, and added once when neither exists.

const VendorMaster = require("../repositories/vendorMaster");

const IN_HOUSE_NAME = "SK Digital";
// A fixed id: two servers starting together can never add it twice
// (Vendor_uuid is unique).
const IN_HOUSE_UUID = "sk-digital-in-house";
const BY_NAME = /^\s*sk\s*digital\s*$/i;

/** The in-house vendor, without writing anything. */
async function findInHouseVendor() {
  const named = await VendorMaster.findOne({ Vendor_name: BY_NAME, Active: { $ne: false } }).sort({ createdAt: 1 }).lean();
  return named || VendorMaster.findOne({ In_house: true, Active: { $ne: false } }).sort({ createdAt: 1 }).lean();
}

/** The in-house vendor; marks or adds SK Digital when needed. */
async function ensureInHouseVendor() {
  const found = await findInHouseVendor();
  if (found?.In_house) return found;
  if (found) return VendorMaster.findOneAndUpdate({ _id: found._id }, { $set: { In_house: true } }, { returnDocument: 'after' }).lean();
  try {
    return await VendorMaster.findOneAndUpdate(
      { Vendor_uuid: IN_HOUSE_UUID },
      { $set: { Active: true, In_house: true }, $setOnInsert: { Vendor_name: IN_HOUSE_NAME, Vendor_type: "jobwork", Jobwork_capable: true, Notes: "Work done in our own shop, including design" } },
      { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true }
    ).lean();
  } catch (err) {
    if (err?.code !== 11000) throw err;
    return VendorMaster.findOne({ Vendor_uuid: IN_HOUSE_UUID }).lean();
  }
}

module.exports = { IN_HOUSE_NAME, ensureInHouseVendor, findInHouseVendor };
