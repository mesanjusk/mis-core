// The new MIS started empty, so it is given the shop's own item groups once: the
// categories of sanjusk.in, with the wedding ones as sub groups. After that they
// belong to staff: a group that was renamed or deleted is never put back.

const { createHash } = require("crypto");
const mongoose = require("mongoose");
const Itemgroup = require("../repositories/itemgroup");
const { AppSetting } = require("../repositories/appSetting");

const DONE_KEY = "starter_item_groups_v1";

const STARTER_GROUPS = [
  { name: "Wedding", children: [
    "Wedding Card", "Readymade Cards", "Invitation", "Golden Acrylic", "Room Itinerary", "Tags", "Welcome Board",
    "Car Sticker", "Playing Cards", "ThankYou Cards", "Wardrobe Planner", "Wedding Badges", "Wedding Cones", "Scratch Card",
  ] },
  ...[
    "Visiting Card", "Envelopes", "Birthday", "Memento", "Trophy", "Acrylic", "Cutouts", "Name Plates", "Housie Tickets",
    "Icard", "Menu Card", "Wrist Band", "Reception Card", "Cocktail Card",
  ].map((name) => ({ name, children: [] })),
];

const key = (value) => String(value || "").trim().toLowerCase();

// The same _id every time: two servers starting together cannot add a group twice.
const groupDoc = (name, parent) => {
  const hash = createHash("sha256").update(`starter-item-group:${key(name)}`).digest("hex");
  return {
    _id: new mongoose.Types.ObjectId(hash.slice(0, 24)),
    Item_group_uuid: `starter-${hash.slice(0, 24)}`,
    Item_group: name,
    groupType: "finished_goods",
    defaultItemType: "finished_item",
    parentGroup_uuid: parent?.Item_group_uuid || "",
    parentGroup: parent?.Item_group || "",
  };
};

/** Adds the groups that are missing, once per database. Returns how many were added. */
async function addStarterItemGroups() {
  if (await AppSetting.exists({ key: DONE_KEY })) return 0;
  const byName = new Map((await Itemgroup.find({}).lean()).map((g) => [key(g.Item_group), g]));
  const missing = [];
  const add = (name, parent) => {
    if (byName.has(key(name))) return byName.get(key(name));
    const doc = groupDoc(name, parent);
    byName.set(key(name), doc);
    missing.push(doc);
    return doc;
  };
  for (const { name, children } of STARTER_GROUPS) {
    const group = add(name);
    // Groups go one level deep, and a parent is found by its id.
    const parent = group.Item_group_uuid && !group.parentGroup_uuid ? group : null;
    for (const child of children) add(child, parent);
  }
  if (missing.length) {
    try {
      await Itemgroup.insertMany(missing, { ordered: false });
    } catch (err) {
      if (err?.code !== 11000) throw err; // another server added them first
    }
  }
  await AppSetting.upsertSetting({ key: DONE_KEY, value: { added: missing.length }, description: "The first item groups were added; staff look after them now." });
  return missing.length;
}

module.exports = { STARTER_GROUPS, addStarterItemGroups };
