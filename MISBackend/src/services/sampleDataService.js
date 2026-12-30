// Made-up customers, vendors, items and orders for trying the new MIS and
// sanjusk.in. Every name starts with TEST. What was added is remembered in
// app_settings, so exactly that is removed again.

const { v4: uuid } = require("uuid");
const { AppSetting } = require("../repositories/appSetting");
const Customers = require("../repositories/customer");
const VendorMaster = require("../repositories/vendorMaster");
const Items = require("../repositories/items");
const ItemDesign = require("../repositories/itemDesign");
const ItemOption = require("../repositories/itemOption");
const ItemPriceTable = require("../repositories/itemPriceTable");
const ItemWebProfile = require("../repositories/itemWebProfile");
const Orders = require("../repositories/order");
const ProductionJob = require("../repositories/productionJob");
const Transaction = require("../repositories/transaction");
const Usertasks = require("../repositories/usertask");
const { createOrder } = require("./orderCreateService");
const { ordersJobs, updateJob } = require("./orderJobService");
const { normalizeTable } = require("../utils/itemPriceTable");
const { cleanWorkSteps } = require("../utils/workSteps");
const { uploadBuffer } = require("../utils/designCloudinary");
const { isTestMode } = require("../utils/testMode");
const logger = require("../utils/logger");
const { customerGroupName } = require("../utils/listMeanings");

const KEY = "sample_data";
const refuse = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const CUSTOMERS = ["TEST Anil Traders", "TEST City Gym", "TEST Meera Boutique", "TEST Rao Hotel", "TEST Sunrise School"];
const VENDORS = [["TEST Flex Press", ["Printing"]], ["TEST Frame Works", ["Framing", "Installation"]], ["TEST Shine Lamination", ["Lamination"]]];
// The same check as the prices page: the website skips a table that fails it.
const priceTable = (input) => {
  const { errors, table } = normalizeTable(input);
  if (errors.length) throw new Error(errors[0]);
  return table;
};
const row = (values, qty, rate) => ({ rowUuid: uuid(), values, qty, rate });
const step = (name, costType = "none", costAmount = 0) => ({ name, costType, costAmount });
const ITEMS = [
  { name: "TEST Visiting Card", group: "Visiting Card", steps: [step("Design"), step("Printing", "per_piece", 1)], text: "Test product. 350 GSM visiting cards.",
    price: { mode: "pack", options: [{ key: "paper", name: "Paper" }], rows: [row({ paper: "Matte" }, 100, 300), row({ paper: "Matte" }, 500, 900), row({ paper: "Glossy" }, 100, 350), row({ paper: "Glossy" }, 500, 1000)] },
    designs: [["Navy", "#1f3a5f"], ["Maroon", "#7a1f2b"], ["Green", "#1f5f3a"]] },
  { name: "TEST Flex with Fitting", group: "Flex", steps: [step("Design"), step("Printing", "per_sqft", 8), step("Frame", "flat", 300), step("Fitting", "flat", 200)], text: "Test product. Flex banner with frame and fitting.",
    price: { mode: "sqft", sizeUnit: "ft", options: [{ key: "material", name: "Material" }], rows: [row({ material: "Normal flex" }, 1, 25), row({ material: "Star flex" }, 1, 35)] }, designs: [["Shop opening", "#b45309"], ["Festival sale", "#6d28d9"]] },
  { name: "TEST Trophy", group: "Trophy", steps: [step("Printing", "per_piece", 40), step("Packing")], text: "Test product. Trophy with name plate.",
    price: { mode: "piece", options: [{ key: "size", name: "Size" }], rows: [row({ size: "Small" }, 1, 250), row({ size: "Large" }, 1, 450)] }, designs: [["Gold", "#a16207"], ["Silver", "#64748b"]] },
];

/** A plain picture with the word TEST. Without photo storage the item has no photo. */
async function picture(name, color, side) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><rect width="900" height="900" fill="#f1f5f9"/><rect x="${side === "Front" ? 90 : 180}" y="240" width="${side === "Front" ? 720 : 540}" height="420" rx="24" fill="${color}"/><text x="450" y="450" font-family="Arial" font-size="84" fill="#fff" text-anchor="middle">TEST</text><text x="450" y="540" font-family="Arial" font-size="42" fill="#fff" text-anchor="middle">${name} - ${side}</text></svg>`;
  const out = await uploadBuffer(Buffer.from(svg), { folder: "mis-test-samples", resource_type: "image", format: "png" });
  return { url: out.secure_url, publicId: out.public_id, kind: "photo", alt: `${name} ${side}` };
}

async function addSamples(user = "") {
  if (!isTestMode()) throw refuse(409, "Test data can only be added while testing.");
  const made = { customers: [], vendors: [], items: [], options: [], at: new Date() };
  // Saved first: a second press, or a stop half way, still knows what to remove.
  const first = await AppSetting.updateOne({ key: KEY }, { $setOnInsert: { value: made, description: "Test records that were added and will be removed" } }, { upsert: true });
  if (!first.upsertedCount) throw refuse(409, "The test data is already there.");
  const note = async (list, id) => { made[list].push(id); await AppSetting.updateOne({ key: KEY }, { $push: { [`value.${list}`]: id } }); return id; };

  try {
    for (const name of CUSTOMERS) await Customers.create({ Customer_uuid: await note("customers", uuid()), Customer_name: name, Customer_group: customerGroupName('regular'), Tags: ["test"] });
    for (const [name, groups] of VENDORS) await VendorMaster.create({ Vendor_uuid: await note("vendors", uuid()), Vendor_name: name, Vendor_type: "jobwork", Vendor_groups: groups });

    let photos = 0;
    for (const item of ITEMS) {
      const itemUuid = await note("items", uuid());
      await Items.create({ Item_uuid: itemUuid, Item_name: item.name, Item_group: item.group, itemType: "finished_item", description: item.text, workSteps: cleanWorkSteps(item.steps) });
      await ItemPriceTable.create({ priceTableUuid: uuid(), itemUuid, itemName: item.name, ...priceTable(item.price), createdBy: user });
      await ItemWebProfile.create({ itemUuid, status: "published", badge: "TEST", description: `${item.text} Please do not order.`, seo: { searchIndexable: false }, createdBy: user });
      const designs = await Promise.all(item.designs.map(async ([name, color], i) => ({
        designUuid: uuid(), itemUuid, name: `${name} (test)`, code: `T${i + 1}`, status: "published", sortOrder: i, createdBy: user,
        photos: await Promise.all(["Front", "Back"].map((side) => picture(name, color, side)))
          .catch((err) => { logger.warn({ err: String(err?.message || err?.error?.message).slice(0, 200) }, "[samples] photo"); return []; }),
      })));
      photos += designs.reduce((n, d) => n + d.photos.length, 0);
      await ItemDesign.insertMany(designs);
    }
    const [card, flex, trophy] = made.items;
    await ItemOption.create({
      optionUuid: await note("options", uuid()), name: "TEST Lamination", scope: "item", itemUuids: [card], selection: "one", createdBy: user,
      choices: [{ choiceUuid: uuid(), label: "No lamination", isDefault: true }, { choiceUuid: uuid(), label: "Matte", priceType: "per_piece", amount: 1, production: { executionMode: "vendor", vendorGroup: "Lamination", costType: "per_piece", costAmount: 0.5 } }],
    });

    const line = (Item_uuid, item, Quantity, Rate, steps) => ({ Item_uuid, Item: ITEMS[item].name, Item_group: ITEMS[item].group, Quantity, Rate, Amount: Quantity * Rate, steps });
    const add = async (customer, body) => {
      const { status, data } = await createOrder({ Customer_uuid: made.customers[customer], orderMode: "items", Items: [], ...body }, { admin: true, user });
      if (status !== 200) throw new Error(data.message);
      return data.result;
    };
    await add(0, { isEnquiry: true, orderMode: "note", orderNote: "500 visiting cards, price wanted" });
    await add(1, { isEnquiry: true, Items: [line(flex, 1, 1, 1200)] });
    await add(2, { Items: [line(card, 0, 500, 1.8)] });
    const inWork = await add(3, { Items: [line(flex, 1, 1, 1500, ["Printing", "Frame", "Fitting"])] });
    const ready = await add(4, { Items: [line(trophy, 2, 10, 250, ["Printing"])] });
    for (const [order, count] of [[inWork, 1], [ready, 9]]) for (const job of (await ordersJobs(order.Order_uuid)).slice(0, count)) await updateJob(job.job_uuid, { done: true, vendorUuid: job.vendor_uuid || made.vendors[0], user });
    logger.info({ photos }, "[samples] test data added");
  } catch (err) {
    await removeSamples();
    throw err;
  }
}

/** Removes the test records, and every order of the test customers. */
async function removeSamples() {
  const made = await AppSetting.getSetting(KEY, null);
  if (!made) return;
  const orders = await Orders.find({ Customer_uuid: { $in: made.customers } }).select("Order_uuid Order_Number").lean();
  const uuids = orders.map((o) => o.Order_uuid);
  if (await Transaction.exists({ $or: [{ Order_uuid: { $in: uuids } }, { Customer_uuid: { $in: made.customers } }, { "Journal_entry.Account_id": { $in: made.customers } }] })) {
    const saved = await AppSetting.getSetting("go_live", {});
    // Accounts were touched: going live clears those too, a plain removal would leave them wrong.
    if (!saved.pending) throw refuse(409, "Bills or payments were made for the test customers. They are removed when you go live.");
  }
  await ProductionJob.deleteMany({ order_uuid: { $in: uuids } });
  await Usertasks.deleteMany({ Remark: { $in: uuids.map((id) => `Auto-assigned from order lifecycle. Order UUID: ${id}`) } });
  await Orders.deleteMany({ _id: { $in: orders.map((o) => o._id) } });
  const items = { $in: made.items };
  await Promise.all([ItemDesign.deleteMany({ itemUuid: items }), ItemPriceTable.deleteMany({ itemUuid: items }), ItemWebProfile.deleteMany({ itemUuid: items }), ItemOption.deleteMany({ optionUuid: { $in: made.options } })]);
  await Items.deleteMany({ Item_uuid: items });
  await VendorMaster.deleteMany({ Vendor_uuid: { $in: made.vendors } });
  await Customers.deleteMany({ Customer_uuid: { $in: made.customers } });
  await AppSetting.deleteOne({ key: KEY });
}

module.exports = { addSamples, removeSamples };
