const { v4: uuid } = require("uuid");
const RateCard = require("../repositories/rateCard");
const Items = require("../repositories/items");
const { initialSubcategories } = require("../utils/weddingCardSubcategories");

const WEDDING_CARD_NAME = /^\s*wedding cards?\s*$/i;

async function findWeddingCardParent() {
  // Prefer the actual Wedding Card Item master, not a separate Rate Card/SKU.
  const direct = await Items.findOne({ Item_name: WEDDING_CARD_NAME });
  if (direct) return direct;
  const existingItem = await Items.findOne({ Item_name: /wedding\s*cards?/i });
  if (existingItem) return existingItem;
  // Compatibility fallback if a legacy Wedding Card Rate Card already exists.
  return RateCard.findOne({ itemName: WEDDING_CARD_NAME });
}

async function getOrCreateWeddingCardParent() {
  const existing = await findWeddingCardParent();
  if (existing) return existing;

  // Only ONE Wedding Card master Item is created if truly absent; all designs
  // live inside it. Items collection already exists in the running MIS.
  return Items.create({
    Item_uuid: uuid(),
    Item_name: "Wedding Card",
    Item_group: "Wedding Card",
    itemType: "finished_item",
    unit: "Nos",
    weddingCardVariants: [],
  });
}

// The item starts without cards; staff add their own. Later renames and removals
// of subcategories must stay as they are, so this happens only once.
async function ensureWeddingCardParent() {
  const parent = await getOrCreateWeddingCardParent();
  if (parent.weddingCardCatalogInitialized) return parent;
  parent.weddingCardSubcategories = initialSubcategories(parent.weddingCardVariants);
  parent.weddingCardCatalogInitialized = true;
  await parent.save();
  return parent;
}
module.exports = { findWeddingCardParent, ensureWeddingCardParent };
