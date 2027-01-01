/**
 * Brings the customers and vendors of the old MIS into this one.
 *
 * The old database (OLD_MONGO_URI) is only read. Customers go under Sundry Debtors,
 * the people we pay under Sundry Creditors, and our own cash and bank accounts under
 * theirs. Balances and entries do not come along.
 *
 * It can run again: a name that is here already is not added twice. Only what is
 * missing on it is filled in: its ledger group and its mobile number.
 */
const mongoose = require("mongoose");
const Customers = require("../repositories/customer");
const Customergroup = require("../repositories/customergroup");
const VendorMaster = require("../repositories/vendorMaster");
const { CODES } = require("../constants/ledgerGroups");
const AppError = require("../utils/AppError");
const meanings = require("../utils/listMeanings");
const logger = require("../utils/logger");
const { knownCompany } = require("./companyContextService");
const { loadHierarchy, withHierarchyLock } = require("./ledgerGroupHierarchy");
const { chosenForParties, partyGroup } = require("./ledgerGroupLedgerService");
const { mobileOf } = require("./excelUploadService");
const registry = require("./accountRegistry");

const text = (value) => String(value ?? "").trim().replace(/\s+/g, " ");
const keyOf = (value) => text(value).toLowerCase();
const TARGET = { customer: CODES.SUNDRY_DEBTORS, supplier: CODES.SUNDRY_CREDITORS, cash: CODES.CASH, bank: CODES.BANK };

async function identify(db) {
  const hello = await db.command({ hello: 1 });
  return `${[...(hello.hosts || [hello.me || ""])].sort().join(",")}/${db.databaseName}`;
}

/** The parties, customer groups and vendors of the old database. */
async function readOld(uri = process.env.OLD_MONGO_URI) {
  if (!uri) throw new AppError("The address of the old database is not on the server. In Render, open mis-core > Environment, add OLD_MONGO_URI with the address the old MIS uses, save, and try again in two minutes.", 409);
  const client = new mongoose.mongo.MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    await client.connect();
    const db = client.db();
    if (await identify(db) === await identify(mongoose.connection.db)) throw new AppError("OLD_MONGO_URI opens the database of this MIS, not the old one.", 409);
    const [parties, groups, vendors] = await Promise.all([
      db.collection("customers").find({}).sort({ _id: 1 }).toArray(),
      db.collection("customergroups").find({}).toArray(),
      db.collection("vendor_masters").find({}).sort({ _id: 1 }).toArray(),
    ]);
    if (!parties.length) throw new AppError("The old database has no customers. Check the database name in OLD_MONGO_URI.", 409);
    return { parties, groups, vendors };
  } catch (err) {
    if (err.isOperational) throw err;
    // The reason can hold the address, so it is not shown.
    logger.error({ name: err.name, code: err.code }, "The old database could not be read");
    throw new AppError("The old database did not answer. Check OLD_MONGO_URI in Render.", 502);
  } finally {
    await client.close().catch(() => {});
  }
}

function purposeOf(group, oldGroups) {
  const saved = oldGroups.get(keyOf(group))?.purpose;
  if (saved && saved !== "none") return saved;
  return Object.keys(meanings.CUSTOMER_PURPOSES).find((p) => meanings.CUSTOMER_PURPOSES[p].re.test(String(group ?? ""))) || "";
}

function kindOf(party, purpose) {
  if (purpose === "bank") return /\bcash\b/i.test(party.Customer_name) ? "cash" : "bank";
  if (purpose === "payable" || purpose === "office_vendor") return "supplier";
  const roles = (party.PartyRoles || []).map((r) => String(r).toLowerCase());
  return roles.includes("vendor") && !roles.includes("customer") ? "supplier" : "customer";
}

/** What would happen with every old party. Writes nothing. */
async function plan(old, tree) {
  const [here, hereGroups, hereVendors, chosen] = await Promise.all([
    Customers.find({}).select("Customer_uuid Customer_name Mobile_number Customer_group Ledger_group_uuid").lean(),
    Customergroup.find({}).select("Customer_group").lean(),
    VendorMaster.find({}).select("Vendor_uuid Vendor_name").lean(),
    chosenForParties(),
  ]);
  const byName = new Map(here.map((c) => [keyOf(c.Customer_name), c]));
  const ids = new Set(here.map((c) => c.Customer_uuid));
  const mobiles = new Set(here.map((c) => mobileOf(c.Mobile_number)).filter(Boolean));
  const groups = new Map(hereGroups.map((g) => [keyOf(g.Customer_group), g.Customer_group]));
  const oldGroups = new Map(old.groups.map((g) => [keyOf(g.Customer_group), g]));
  const newGroups = new Map(), seen = new Set(), rows = [], add = [], change = [];

  const freeMobile = (value) => {
    const mobile = mobileOf(value);
    if (!mobile || mobiles.has(mobile)) return "";
    mobiles.add(mobile);
    return mobile;
  };
  const take = (party) => {
    const name = text(party.Customer_name);
    if (!name || seen.has(keyOf(name))) return;
    seen.add(keyOf(name));
    const purpose = purposeOf(party.Customer_group, oldGroups);
    const kind = kindOf(party, purpose);
    const target = tree.code(TARGET[kind]);
    const row = { name, kind, group: target.group_name, status: "skip", message: "Already in the MIS." };
    rows.push(row);

    const present = byName.get(keyOf(name));
    if (present) {
      const now = partyGroup(tree, present, chosen);
      const set = {};
      // A group someone chose here stays. One that is missing, or says customer for a vendor, is put right.
      if (!present.Ledger_group_uuid && now !== target && (!now || kind === "supplier")) set.Ledger_group_uuid = target.group_uuid;
      const mobile = present.Mobile_number ? "" : freeMobile(party.Mobile_number);
      if (mobile) set.Mobile_number = mobile;
      if (Object.keys(set).length) {
        Object.assign(row, { status: "update", message: [set.Ledger_group_uuid && `moves to ${target.group_name}`, mobile && "gets its mobile number"].filter(Boolean).join(", ") });
        change.push({ row, id: present._id, set });
      } else if (now) row.group = now.group_name;
      return;
    }

    let group = text(party.Customer_group);
    if (!group || (kind === "supplier" && !["payable", "office_vendor"].includes(purpose))) group = meanings.customerGroupName(kind === "supplier" ? "payable" : "regular");
    if (!groups.has(keyOf(group))) {
      groups.set(keyOf(group), group);
      newGroups.set(group, purpose);
    }
    group = groups.get(keyOf(group));
    const mobile = freeMobile(party.Mobile_number);
    const uuid = text(party.Customer_uuid);
    const keepsId = uuid && !ids.has(uuid);
    if (keepsId) ids.add(uuid);
    Object.assign(row, { status: "new", message: text(party.Mobile_number) && !mobile ? "without its mobile number: it is wrong, or another party has it" : "" });
    const follows = partyGroup(tree, { Customer_group: group }, chosen) === target;
    add.push({ row, doc: {
      // The same identity as in the old MIS, so its old entries can be matched later.
      ...(keepsId ? { Customer_uuid: uuid } : {}), ...(mobile ? { Mobile_number: mobile } : {}),
      Customer_name: name, Customer_group: group, Ledger_group_uuid: follows ? "" : target.group_uuid, Email: text(party.Email),
      Status: text(party.Status) || "active", PartyRoles: kind === "supplier" ? [...new Set(["vendor", ...(party.PartyRoles || []).filter((r) => r === "customer" && (party.PartyRoles || []).includes("vendor"))])] : party.PartyRoles,
      Tags: (Array.isArray(party.Tags) ? party.Tags : []).filter((t) => kind !== "supplier" || t !== "customer"),
      Capabilities: (party.Capabilities || []).filter((c) => ["design", "print", "postprint", "delivery"].includes(c)),
      LastInteraction: party.LastInteraction || new Date(),
    } });
  };
  old.parties.forEach(take);

  // Vendors of the old vendor list: on the vendor list here, and with a ledger.
  const vendorNames = new Set(hereVendors.map((v) => keyOf(v.Vendor_name))), vendorIds = new Set(hereVendors.map((v) => v.Vendor_uuid));
  const addVendors = [];
  for (const v of old.vendors) {
    const name = text(v.Vendor_name);
    if (!name || v.In_house) continue;
    take({ Customer_name: name, Customer_group: "", Mobile_number: v.Mobile_number, Email: v.Email, PartyRoles: ["vendor"] });
    if (vendorNames.has(keyOf(name)) || vendorIds.has(v.Vendor_uuid)) continue;
    vendorNames.add(keyOf(name));
    vendorIds.add(v.Vendor_uuid);
    addVendors.push({
      Vendor_uuid: v.Vendor_uuid, Vendor_name: name, Mobile_number: text(v.Mobile_number), Address: text(v.Address), GST: text(v.GST), Email: text(v.Email), Payment_terms: text(v.Payment_terms),
      Vendor_type: ["material", "jobwork", "mixed"].includes(v.Vendor_type) ? v.Vendor_type : "mixed", Active: v.Active !== false,
      Raw_material_capable: Boolean(v.Raw_material_capable), Jobwork_capable: v.Jobwork_capable !== false, Vendor_groups: Array.isArray(v.Vendor_groups) ? v.Vendor_groups.map(String) : [],
    });
  }
  return { rows, add, change, addVendors, newGroups };
}

/** insertMany that names the rows that failed instead of stopping at the first. */
async function insertAll(Model, docs, failed) {
  for (let i = 0; i < docs.length; i += 500) {
    const part = docs.slice(i, i + 500);
    try {
      await Model.insertMany(part, { ordered: false });
    } catch (err) {
      const errors = err.writeErrors || [];
      if (!errors.length) throw err;
      for (const e of errors) failed.add(part[e.index ?? e.err?.index]);
    }
  }
}

async function bringOldCustomers({ save = false, uri } = {}) {
  await meanings.ensureFresh();
  const old = await readOld(uri);
  const company = await knownCompany();
  const answer = ({ rows, addVendors, newGroups }) => ({ rows, vendors: addVendors.length, newGroups: [...newGroups.keys()] });
  if (!save) return answer(await plan(old, await loadHierarchy(company)));

  const done = await withHierarchyLock(company, async (tree) => {
    const todo = await plan(old, tree);
    for (const [name, purpose] of todo.newGroups) await Customergroup.create({ Customer_group: name, Customer_group_uuid: require("crypto").randomUUID(), purpose });
    const failed = new Set();
    await insertAll(Customers, todo.add.map((a) => a.doc), failed);
    for (const { row, doc } of todo.add) Object.assign(row, failed.has(doc) ? { status: "error", message: "Could not be saved. Press the button again." } : { status: "saved" });
    for (const { row, id, set } of todo.change) {
      await Customers.updateOne({ _id: id }, { $set: set });
      row.status = "saved";
    }
    await insertAll(VendorMaster, todo.addVendors, new Set());
    return todo;
  });
  await meanings.reload();
  registry.invalidateCache();
  logger.info({ saved: done.rows.filter((r) => r.status === "saved").length, vendors: done.addVendors.length }, "Customers of the old MIS brought in");
  return answer(done);
}

module.exports = { bringOldCustomers };
