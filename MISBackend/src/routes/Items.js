const { requireAuth } = require('../middleware/auth');
const express = require("express");
const router = express.Router();
const Items = require("../repositories/items");
const { cleanWorkSteps } = require('../utils/workSteps');
const { v4: uuid } = require("uuid");
const Order = require("../repositories/order");
const logger = require('../utils/logger');

const normalizeArray = (value) => {
  if (!value) return [];
  if (Array.isArray(value)) return value.map((v) => String(v || "").trim()).filter(Boolean);
  return String(value)
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
};

router.use(requireAuth);

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Same name ignoring case and surrounding spaces ("Visiting card " = "Visiting Card").
const sameNameFilter = (name) => ({ Item_name: { $regex: `^\\s*${escapeRegex(String(name).trim())}\\s*$`, $options: "i" } });

// Add Item asks this while the name is typed, so a duplicate is caught before saving.
router.get("/name-check", async (req, res) => {
  const name = String(req.query?.name || "").trim().slice(0, 200);
  if (!name) return res.json({ success: true, exists: false });
  try {
    const found = await Items.findOne(sameNameFilter(name)).select("_id Item_name Item_group").lean();
    return res.json({ success: true, exists: Boolean(found), item: found || null });
  } catch (err) {
    logger.error({ err: err?.message }, "Item name check failed");
    return res.status(500).json({ success: false, message: "Could not check the item name" });
  }
});

router.post("/addItem", async (req, res) => {
  const {
    Item_name,
    Item_group,
    itemType = "finished_item",
    unit = "Nos",
    stockTracked = false,
    openingStock = 0,
    reorderLevel = 0,
    defaultPurchaseRate = 0,
    defaultSaleRate = 0,
    executionMode = "stock",
    preferredVendorUuids = [],
    preferredUserGroups = [],
    preferredUserNames = [],
    description = "",
    workSteps,
  } = req.body;

  try {
    const name = String(Item_name || "").trim();
    if (!name) return res.status(400).json({ success: false, message: "Item name is required" });
    const check = await Items.findOne(sameNameFilter(name)).select("_id Item_name").lean();
    if (check) {
      return res.status(409).json({ success: false, message: `An item named "${check.Item_name}" already exists`, item: check });
    }

    // Items of a group usually go through the same work: start from the last one.
    const steps = Array.isArray(workSteps)
      ? cleanWorkSteps(workSteps)
      : (await Items.findOne({ Item_group, "workSteps.0": { $exists: true } }).sort({ _id: -1 }).select("workSteps").lean())?.workSteps;

    const newItem = new Items({
      ...(steps?.length ? { workSteps: steps } : {}),
      Item_name: name,
      Item_group,
      Item_uuid: uuid(),
      itemType,
      unit,
      stockTracked: Boolean(stockTracked),
      openingStock: Number(openingStock || 0),
      reorderLevel: Number(reorderLevel || 0),
      defaultPurchaseRate: Number(defaultPurchaseRate || 0),
      defaultSaleRate: Number(defaultSaleRate || 0),
      executionMode,
      preferredVendorUuids: normalizeArray(preferredVendorUuids),
      preferredUserGroups: normalizeArray(preferredUserGroups),
      preferredUserNames: normalizeArray(preferredUserNames),
      description: String(description || "").trim(),
    });
    await newItem.save();
    return res.status(201).json({ success: true, result: newItem });
  } catch (e) {
    logger.error("Error saving Item:", e);
    res.status(500).json({ success: false, message: e.message || "Server error" });
  }
});

const MAX_PAGE_SIZE = 100;

// Paged list for screens that load more as the user scrolls:
// ?page=1&limit=30&q=card returns { result, total, page, hasMore }.
// Without ?limit the whole list is returned, as before.
async function pagedItemList(query) {
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 30, 1), MAX_PAGE_SIZE);
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const q = String(query.q || "").trim().slice(0, 100);
  const filter = q
    ? { $or: [{ Item_name: { $regex: escapeRegex(q), $options: "i" } }, { Item_group: { $regex: escapeRegex(q), $options: "i" } }] }
    : {};
  const [rows, total] = await Promise.all([
    Items.find(filter).select("-weddingCardVariants").sort({ Item_name: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    Items.countDocuments(filter),
  ]);
  // "Used" only needs checking for the names on this page.
  const names = rows.map((r) => r.Item_name).filter(Boolean);
  const used = new Set(names.length ? await Order.distinct("Items.Item", { "Items.Item": { $in: names } }) : []);
  return {
    success: true,
    result: rows.map((r) => ({ ...r, isUsed: used.has(r.Item_name) })),
    total,
    page,
    hasMore: page * limit < total,
  };
}

router.get("/GetItemList", async (req, res) => {
  try {
    if (req.query?.limit) return res.json(await pagedItemList(req.query));
    const [data, usedNames] = await Promise.all([
      Items.find({}).select("-weddingCardVariants").sort({ Item_name: 1 }).lean(),
      Order.distinct("Items.Item"),
    ]);
    const used = new Set(usedNames);
    const itemWithUsage = data.map((i) => ({ ...i, isUsed: used.has(i.Item_name) }));

    res.json({ success: true, result: itemWithUsage });
  } catch (err) {
    logger.error("Error fetching Item:", err);
    res.status(500).json({ success: false, message: err.message || err });
  }
});

router.get('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const item = await Items.findById(id).select('-weddingCardVariants');
    if (!item) {
      return res.status(404).json({ success: false, message: 'Item not found' });
    }
    res.status(200).json({ success: true, result: item });
  } catch (error) {
    logger.error('Error fetching item:', error);
    res.status(500).json({ success: false, message: 'Error fetching item', error: error.message });
  }
});

// The work of an item (Design, Printing, Frame, Fitting…), ticked on orders.
// wholeGroup: the same list for every item of its group.
router.put('/work-steps/:itemUuid', async (req, res) => {
  try {
    const item = await Items.findOne({ Item_uuid: String(req.params.itemUuid) }).select('Item_uuid Item_group').lean();
    if (!item) return res.status(404).json({ success: false, message: 'Item not found' });
    const workSteps = cleanWorkSteps(req.body?.steps);
    const filter = req.body?.wholeGroup === true && item.Item_group ? { Item_group: item.Item_group } : { Item_uuid: item.Item_uuid };
    const { matchedCount } = await Items.updateMany(filter, { $set: { workSteps } });
    return res.json({ success: true, result: workSteps, items: matchedCount });
  } catch (error) {
    logger.error(error);
    return res.status(500).json({ success: false, message: 'The work list could not be saved' });
  }
});

router.put('/update/:id', async (req, res) => {
  const { id } = req.params;
  const { weddingCardVariants: _protectedWeddingCardCatalogue, ...safeBody } = req.body || {};
  // Only touch the preferred* lists when the request sends them, so a partial
  // edit (e.g. renaming an item) does not wipe the item's preferred vendors/staff.
  const payload = { ...safeBody };
  if (Object.prototype.hasOwnProperty.call(payload, "workSteps")) payload.workSteps = cleanWorkSteps(payload.workSteps);
  for (const key of ['preferredVendorUuids', 'preferredUserGroups', 'preferredUserNames']) {
    if (Object.prototype.hasOwnProperty.call(safeBody, key)) payload[key] = normalizeArray(safeBody[key]);
  }
  try {
    const existing = await Items.findById(id).select('Item_name weddingCardVariants').lean();
    if (existing?.weddingCardVariants?.length && safeBody.Item_name &&
        !/^wedding cards?$/i.test(String(safeBody.Item_name).trim())) {
      return res.status(409).json({ success: false, message: 'Wedding Card parent name cannot change while designs exist' });
    }
    const item = await Items.findByIdAndUpdate(id, payload, { returnDocument: 'after' });
    if (!item) {
      return res.status(404).json({ success: false, message: 'Item not found' });
    }
    const safeResult = item.toObject();
    delete safeResult.weddingCardVariants;
    res.json({ success: true, result: safeResult });
  } catch (error) {
    logger.error(error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

router.delete('/Delete/:itemId', async (req, res) => {
  const { itemId } = req.params;
  try {
    const existing = await Items.findById(itemId).lean();
    if (existing?.weddingCardVariants?.length) {
      return res.status(409).json({ success: false, message: 'Manage Wedding Card designs in Rate Calculator rather than deleting the parent item' });
    }
    if (existing && await Order.exists({ 'Items.Item': existing.Item_name })) {
      return res.status(409).json({ success: false, message: `${existing.Item_name} is on an order, so it cannot be deleted. Hide it from the website instead.` });
    }
    const item = await Items.findByIdAndDelete(itemId);
    if (!item) {
      return res.status(404).json({ success: false, message: 'Item not found' });
    }
    return res.status(200).json({ success: true, message: 'Item deleted successfully' });
  } catch (_error) {
    return res.status(500).json({ success: false, message: 'Error deleting item' });
  }
});

module.exports = router;
