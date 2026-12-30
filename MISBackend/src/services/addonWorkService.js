// The add-ons picked on an order line become work on the order: who does it
// (SK Digital for in-house work, or a vendor of the add-on's vendor group), how
// much, and what it should cost us. They are kept in Orders.workRows, next to
// the materials.
//
// A wedding card's own services (designing, printing, packing, name label) are
// in-house work unless staff choose another vendor on the order.
//
// Nothing is posted to a vendor's account from here: the cost is an estimate.

const { v4: uuid } = require("uuid");
const Orders = require("../repositories/order");
const ItemOption = require("../repositories/itemOption");
const ItemPriceTable = require("../repositories/itemPriceTable");
const VendorMaster = require("../repositories/vendorMaster");
const Items = require("../repositories/items");
const { stepsOf } = require("../utils/workSteps");
const { ensureInHouseVendor } = require("./inHouseVendorService");
const ProductionJob = require("../repositories/productionJob");
const { syncOrderJobs } = require("./orderJobService");
const { idToFilter } = require("../utils/orderHelpers");
const { DEFAULT_SERVICES, SERVICES } = require("../utils/lineQuote");
const { SIZE_PRICE_TYPES, cardRefs, optionsForItem } = require("../utils/optionPricing");

const key = (v) => String(v ?? "").trim().toLowerCase();
const round = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** The choices behind a line: what was picked, plus the default of every add-on left alone. */
function picksOf(line, options) {
  const choice = line.priceChoice || {};
  const addons = choice.addons || {};
  const [brand, code] = String(choice.card || "").split(":");
  const offered = new Set(optionsForItem(options, { Item_uuid: line.Item_uuid, Item_group: line.Item_group, refs: cardRefs(brand, code) }, { sizePriced: true }).map((o) => o.optionUuid));
  const picks = [];
  for (const option of options) {
    const wanted = [addons[option.optionUuid] ?? []].flat().map(String);
    let chosen = (option.choices || []).filter((c) => wanted.includes(c.choiceUuid));
    if (!wanted.length && option.selection !== "many" && offered.has(option.optionUuid)) chosen = option.choices.filter((c) => c.isDefault && c.active !== false).slice(0, 1);
    for (const c of chosen) picks.push({ option, choice: c });
  }
  return picks;
}

/** Quantity, unit and our cost per unit of one add-on. */
function workSize(line, production, table) {
  const cost = Number(production.costAmount) || 0;
  const qty = Number(line.Quantity) || 0;
  if (production.costType === "flat") return { requiredQty: 1, unit: "Job", estimatedCost: cost };
  // Sizes are in feet, except on a price list kept in inches.
  const toFt = table?.mode === "sqft" && table.sizeUnit === "in" ? 1 / 12 : 1;
  const w = (Number(line.priceChoice?.width) || 0) * toFt, h = (Number(line.priceChoice?.height) || 0) * toFt;
  const per = { per_piece: 1, per_sqft: w * h, per_running_ft: 2 * (w + h) }[production.costType] || 0;
  return { requiredQty: qty, unit: "Nos", estimatedCost: round(cost * per) };
}

/** The usual vendor, or the only vendor of the group. Otherwise staff choose on the order. */
function vendorFor(production, vendors, inHouse) {
  if (production.executionMode === "in_house") return inHouse;
  const usual = vendors.find((v) => v.Vendor_uuid === production.vendorUuid);
  if (usual || !production.vendorGroup) return usual || (production.ourselves ? inHouse : null);
  const able = vendors.filter((v) => (v.Vendor_groups || []).some((g) => key(g) === key(production.vendorGroup)));
  if (!able.length && production.ourselves) return inHouse; // nobody else does it
  return able.length === 1 ? able[0] : null;
}

/** The item's own work, as ticked on the line: Design, Printing, Frame, Fitting… */
async function stepWork(lines) {
  const ids = [...new Set((lines || []).map((l) => l.Item_uuid).filter(Boolean))];
  const items = ids.length ? await Items.find({ Item_uuid: { $in: ids }, "workSteps.0": { $exists: true } }).select("Item_uuid workSteps").lean() : [];
  return (lines || []).flatMap((line) => stepsOf(line, items.find((i) => i.Item_uuid === line.Item_uuid)).map((s) => ({
    sourceItemUuid: line.Item_uuid, sourceItemName: line.Item, itemGroup: line.Item_group || "", line,
    addonKey: `step:${key(s.name)}`, isStep: true, itemName: s.name,
    production: { executionMode: "vendor", vendorGroup: s.vendorGroup, vendorUuid: s.vendorUuid, costType: s.costType, costAmount: s.costAmount, ourselves: true },
  })));
}

const sameWork = (row) => `${key(row.sourceItemName)}|${row.addonKey}`;

/**
 * Work rows for the add-ons on these lines.
 * previous: the order's saved work rows. A service that is still on the order
 * keeps its vendor and progress when the order is edited.
 */
async function buildAddonWorkRows(lines, { previous = [], dueDate = null } = {}) {
  const chosen = (lines || []).filter((l) => l.priceChoice && (l.priceChoice.addons || l.priceChoice.card || l.Item_uuid));
  const wanted = await stepWork(lines);
  if (!chosen.length && !wanted.length) return [];
  const options = chosen.length ? await ItemOption.find({}).lean() : [];
  for (const line of chosen) {
    const base = { sourceItemUuid: line.Item_uuid || "", sourceItemName: line.Item, itemGroup: line.Item_group || "", line };
    if (line.priceChoice.card) {
      const on = Array.isArray(line.priceChoice.services) ? line.priceChoice.services : DEFAULT_SERVICES;
      for (const [service, label] of SERVICES) {
        if (on.includes(service)) wanted.push({ ...base, addonKey: `card:${service}`, itemName: label, production: { executionMode: "in_house" } });
      }
    }
    for (const { option, choice } of picksOf(line, options)) {
      const production = choice.production || {};
      if (!["in_house", "vendor"].includes(production.executionMode)) continue;
      wanted.push({ ...base, addonKey: `${option.optionUuid}:${choice.choiceUuid}`, itemName: `${option.name}: ${choice.label}`, itemUuid: production.serviceItemUuid || "", production });
    }
  }
  if (!wanted.length) return [];

  const bySize = wanted.filter((w) => SIZE_PRICE_TYPES.has(w.production.costType)).map((w) => w.sourceItemUuid).filter(Boolean);
  const [vendors, inHouse, tables] = await Promise.all([
    wanted.some((w) => w.production.executionMode === "vendor") ? VendorMaster.find({ Active: { $ne: false } }).select("Vendor_uuid Vendor_name Vendor_groups").lean() : [],
    wanted.some((w) => w.production.executionMode === "in_house" || w.production.ourselves) ? ensureInHouseVendor() : null,
    bySize.length ? ItemPriceTable.find({ itemUuid: { $in: bySize }, status: "active" }).select("itemUuid mode sizeUnit").lean() : [],
  ]);
  const before = (previous || []).filter((r) => r.addonKey).map((r) => (r.toObject ? r.toObject() : r));

  return wanted.map(({ line, production, ...row }) => {
    const size = workSize(line, production, tables.find((t) => t.itemUuid === row.sourceItemUuid));
    const at = before.findIndex((r) => sameWork(r) === sameWork(row));
    const old = at >= 0 ? before.splice(at, 1)[0] : null;
    const vendor = vendorFor(production, vendors, inHouse);
    return {
      workRowId: old?.workRowId || uuid(),
      type: "service",
      reservedQty: 0,
      consumedQty: 0,
      actualCost: 0,
      note: "",
      ...row,
      ...size,
      executionMode: old?.executionMode || (vendor?.In_house ? "in_house" : production.executionMode),
      vendorGroup: production.vendorGroup || "",
      assignedVendorCustomerUuid: old?.assignedVendorCustomerUuid || vendor?.Vendor_uuid || null,
      assignedVendorName: old?.assignedVendorName || vendor?.Vendor_name || null,
      assignLater: !(old?.assignedVendorCustomerUuid || vendor),
      status: old && old.status !== "pending" ? old.status : vendor || old?.assignedVendorCustomerUuid ? "assigned" : "pending",
      dueDate,
    };
  });
}

const refuse = (statusCode, message) => Object.assign(new Error(message), { statusCode });

/** Staff choose who does a service on an order, or mark it done. */
async function updateServiceWork({ orderId, workRowId, vendorUuid, done, user = "" }) {
  const filter = idToFilter(orderId);
  const order = filter && await Orders.findOne(filter).select("workRows Order_uuid Order_Number").lean();
  if (!order) throw refuse(404, "Order not found");
  const row = (order.workRows || []).find((r) => r.workRowId === workRowId);
  if (!row?.addonKey) throw refuse(404, "This service is not on the order any more. Reload the order.");
  if (await ProductionJob.exists({ order_uuid: order.Order_uuid, order_key: `work:${workRowId}`, billedAt: { $ne: null } })) throw refuse(409, "The bill for this work is already in the vendor's account.");
  const set = {};
  let vendorId = row.assignedVendorCustomerUuid;
  if (typeof vendorUuid === "string") {
    const vendor = vendorUuid ? await VendorMaster.findOne({ Vendor_uuid: vendorUuid, Active: { $ne: false } }).lean() : null;
    if (vendorUuid && !vendor) throw refuse(400, "This vendor is not in the vendor list.");
    vendorId = vendor?.Vendor_uuid || null;
    Object.assign(set, {
      "workRows.$.assignedVendorCustomerUuid": vendorId, "workRows.$.assignedVendorName": vendor?.Vendor_name || null,
      "workRows.$.assignLater": !vendor, ...(vendor ? { "workRows.$.executionMode": vendor.In_house ? "in_house" : "vendor" } : {}),
    });
  }
  const isDone = typeof done === "boolean" ? done : row.status === "done";
  if (isDone && !vendorId) throw refuse(400, "Choose who did this work first.");
  set["workRows.$.status"] = isDone ? "done" : vendorId ? "assigned" : "pending";
  const { matchedCount } = await Orders.updateOne({ _id: order._id, "workRows.workRowId": workRowId }, { $set: set });
  if (!matchedCount) throw refuse(409, "The order was changed meanwhile. Reload the order.");
  await syncOrderJobs(order.Order_uuid, { user });
  return Orders.findById(order._id).lean();
}

module.exports = { buildAddonWorkRows, updateServiceWork };
