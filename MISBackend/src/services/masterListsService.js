// Add, rename, change and delete the entries of every master list
// (constants/masterLists.js). A rename changes every record that carries the
// name; an entry that is in use is deleted only by moving its records to another.

const { createHash } = require("crypto");
const mongoose = require("mongoose");
const { v4: uuid } = require("uuid");
const { LISTS, PAGES, ACCESS, PENDING_REASONS } = require("../constants/masterLists");
const meanings = require("../utils/listMeanings");
const { atomically } = require("../utils/atomically");
const { tierFor, resolveHierarchyRole, normalizeRole } = require("../utils/roleHierarchy");
const { AppSetting } = require("../repositories/appSetting");
const registry = require("./accountRegistry");
const { knownCompany } = require("./companyContextService");
const { loadHierarchy, withHierarchyLock } = require("./ledgerGroupHierarchy");
const ledgerGroups = require("./ledgerGroupLedgerService");

const { key } = meanings;
const m = (name) => (name === "appSetting" ? AppSetting : require(`../repositories/${name}`));
const refuse = (statusCode, message, more) => Object.assign(new Error(message), { statusCode, ...more });
const clean = (value, max = 80) => String(value ?? "").replace(/[\u0000-\u001f<>{}]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const isSystemAccount = (doc) => Object.prototype.hasOwnProperty.call(registry.SYSTEM_ACCOUNT_META, key(doc.Account_name));

const defOf = (kind) => {
  if (!Object.prototype.hasOwnProperty.call(LISTS, kind)) throw refuse(404, "This list was not found.");
  return LISTS[kind];
};
const scope = (kind, def) => (def.entryList ? { list: kind } : def.model === "accounts" ? { Is_archived: { $ne: true } } : {});
const idOf = (def, doc) => String((def.idField !== "_id" && doc[def.idField]) || doc._id);
const rowsOf = async (kind, def) => (await m(def.model).find(scope(kind, def)).lean()).filter((d) => clean(d[def.nameField]));
const findRow = async (kind, def, id) => {
  const row = (await rowsOf(kind, def)).find((d) => idOf(def, d) === String(id) || String(d._id) === String(id));
  if (!row) throw refuse(404, `This ${def.one} was not found.`);
  return row;
};

/** What a record holds for an entry: its name, or its id for a ledger account. */
const refValue = (def, doc) => (def.byId ? idOf(def, doc) : doc[def.nameField]);

/** Map of name -> { total, parts: ["3 users"] }. */
async function usage(def) {
  const out = new Map();
  for (const ref of def.refs) {
    const counts = await m(ref.model).aggregate([
      ...(ref.array ? [{ $unwind: `$${ref.path}` }] : []), ...(ref.inside ? [{ $unwind: `$${ref.inside}` }] : []),
      { $match: { [ref.path]: { $nin: ["", null] } } },
      // A record that names the entry twice is still one record.
      { $group: { _id: { name: `$${ref.path}`, doc: "$_id" } } },
      { $group: { _id: "$_id.name", count: { $sum: 1 } } },
    ]);
    const byName = new Map();
    for (const c of counts) byName.set(key(c._id), (byName.get(key(c._id)) || 0) + c.count);
    for (const [name, count] of byName) {
      const row = out.get(name) || { total: 0, blocking: 0, parts: [] };
      row.total += count;
      if (!ref.keep) row.blocking += count;
      row.parts.push(`${count} ${ref.what}`);
      out.set(name, row);
    }
  }
  return out;
}

/** Points every record from one value to another. */
async function repoint(def, from, to) {
  for (const ref of def.refs) {
    if (ref.keep) continue;
    const Model = m(ref.model);
    // Older records may differ in capitals or spaces: all spellings are moved.
    const spellings = (await Model.distinct(ref.path)).filter((v) => typeof v === "string" && key(v) === key(from) && v !== to);
    if (!spellings.length) continue;
    const match = { [ref.path]: { $in: spellings } };
    if (ref.array) {
      await Model.updateMany(match, { $addToSet: { [ref.path]: to } });
      await Model.updateMany(match, { $pull: { [ref.path]: { $in: spellings } } });
    } else if (ref.inside) {
      const rest = ref.path.slice(ref.inside.length + 1);
      await Model.updateMany(match, { $set: { [`${ref.inside}.$[row].${rest}`]: to } }, { arrayFilters: [{ [`row.${rest}`]: { $in: spellings } }] });
    } else await Model.updateMany(match, { $set: { [ref.path]: to } });
  }
}

/** Phone number settings name the groups whose numbers staff may see. */
async function repointVisibility(kind, from, to) {
  const list = { "user-groups": "userGroups", "customer-groups": "customerGroups" }[kind];
  if (!list) return;
  const { SETTING_KEY } = require("../utils/mobileVisibility");
  const saved = await AppSetting.getSetting(SETTING_KEY, null);
  if (!saved?.[list]?.some((n) => key(n) === key(from))) return;
  const names = saved[list].filter((n) => key(n) !== key(from));
  if (to) names.push(to);
  await AppSetting.updateOne({ key: SETTING_KEY }, { $set: { [`value.${list}`]: [...new Set(names)] } });
}

/** The value a field has now, also when it was never set. */
function current(kind, field, doc) {
  if (field.key === "accessAs") {
    const role = resolveHierarchyRole(normalizeRole(doc.accessAs || doc.User_group));
    return ACCESS.find(([v]) => resolveHierarchyRole(normalizeRole(v)) === role)?.[0] || doc.accessAs || doc.User_group;
  }
  if (field.key === "purpose") return doc.purpose || meanings.customerPurpose(doc.Customer_group) || "none";
  if (field.key === "postsTo") return doc.postsTo || require("./accountingPostingService").resolvePaymentAccountName(doc.Payment_name);
  if (field.type === "check") return field.on === undefined ? Boolean(doc[field.key]) : doc[field.key] === field.on;
  return doc[field.key] ?? "";
}

/** Why something cannot be done, in words for the screen. Empty: it can. */
function locks(kind, doc) {
  if (kind !== "ledger-accounts" || !isSystemAccount(doc)) return {};
  return { name: "MIS posts to this account by itself, so its name and type stay.", delete: "MIS posts to this account by itself, so it cannot be deleted." };
}

/** Gives the entry to exactly these people. */
async function setPeople(field, name, userUuids) {
  await m("users").updateMany({ User_uuid: { $in: userUuids } }, { $addToSet: { [field.path]: name } });
  await m("users").updateMany({ User_uuid: { $nin: userUuids }, [field.path]: name }, { $pull: { [field.path]: name } });
}

/** The chosen people, checked; undefined when none were sent. */
async function peopleToSave(field, input) {
  const sent = field && input[field.key];
  if (sent === undefined) return undefined;
  if (!Array.isArray(sent) || sent.some((v) => typeof v !== "string")) throw refuse(400, `${field.label}: choose from the list.`);
  const chosen = [...new Set(sent)];
  if (await m("users").countDocuments({ User_uuid: { $in: chosen }, Office_pc: { $ne: true } }) !== chosen.length) throw refuse(400, "One of these users was not found. Please open the page again.");
  return chosen;
}
const peopleField = (def) => def.fields.find((f) => f.type === "people");

async function read(kind) {
  const def = defOf(kind);
  await meanings.reload();
  const [docs, used] = await Promise.all([rowsOf(kind, def), usage(def)]);
  const groups = def.fields.some((f) => f.type === "ledgerGroup") ? await loadHierarchy(await knownCompany()) : null;
  const withPeople = peopleField(def);
  const staff = withPeople ? await m("users").find({ Office_pc: { $ne: true } }).select(`User_uuid User_name ${withPeople.path}`).sort({ User_name: 1 }).lean() : [];
  const value = (f, doc) => (f.type === "people" ? staff.filter((u) => (u[f.path] || []).includes(doc[def.nameField])).map((u) => u.User_uuid) : current(kind, f, doc));
  const children = (doc) => (kind === "item-groups" ? docs.filter((d) => d.parentGroup_uuid && d.parentGroup_uuid === doc.Item_group_uuid).length : 0);
  const rows = docs.map((doc) => {
    const u = used.get(key(refValue(def, doc))) || { total: 0, blocking: 0, parts: [] };
    const subs = children(doc);
    return {
      id: idOf(def, doc), name: doc[def.nameField],
      values: Object.fromEntries(def.fields.map((f) => [f.key, value(f, doc)])),
      used: u.blocking, usedText: [...u.parts, ...(subs ? [`${subs} sub groups`] : [])].join(", "), subs, locked: locks(kind, doc),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const fields = def.fields.map(({ on: _on, off: _off, ...f }) => {
    if (f.type === "people") return { key: f.key, label: f.label, type: f.type, options: staff.map((u) => [u.User_uuid, u.User_name]) };
    // Each choice: id, full path, and the type a ledger of that group has. One that is
    // switched off is offered only while an entry still has it.
    if (f.type === "ledgerGroup") return { ...f, type: "select", options: [...(f.empty ? [["", f.empty]] : []), ...groups.inOrder().map(({ row }) => row)
      .filter((g) => (g.is_active || docs.some((d) => d[f.key] === g.group_uuid)) && (!f.statement || g.financial_statement === f.statement))
      .map((g) => [g.group_uuid, groups.path(g.group_uuid), ledgerGroups.accountFieldsOf(g).Account_type])] };
    if (f.type === "parent") return { ...f, type: "select", options: [["", "None (main group)"], ...rows.filter((r) => !r.values.parentGroup_uuid).map((r) => [r.id, r.name])] };
    return f;
  });
  return { kind, title: def.title, one: def.one, help: def.help || "", fields, rows };
}

async function overview() {
  const lists = await Promise.all(Object.entries(LISTS).map(async ([kind, def]) => ({ key: kind, title: def.title, count: (await rowsOf(kind, def)).length })));
  const pages = await Promise.all(PAGES.map(async ({ model, ...p }) => ({ ...p, count: await m(model).countDocuments({}) })));
  return [...pages, ...lists];
}

/** The fields to save, checked. Only what was sent. */
async function fieldsToSave(kind, def, input, doc) {
  const out = {};
  for (const f of def.fields) {
    if (f.type === "people") continue; // kept on the users (setPeople)
    if (input[f.key] === undefined) {
      if (!doc && f.required) throw refuse(400, `Choose: ${f.label}.`);
      continue;
    }
    const value = input[f.key];
    if (f.type === "check") out[f.key] = f.on === undefined ? value === true : value === true ? f.on : f.off;
    else if (f.type === "number") {
      if (value === "" || value === null) continue;
      if (!Number.isInteger(Number(value)) || Number(value) < 1 || Number(value) > 9999999) throw refuse(400, `${f.label} must be a whole number.`);
      out[f.key] = Number(value);
    } else if (f.type === "text") out[f.key] = clean(value, 300);
    else {
      const text = clean(value);
      if (!text && f.required) throw refuse(400, `Choose: ${f.label}.`);
      const same = doc && text === current(kind, f, doc);
      if (f.type === "select" && !same && !f.options.some(([v]) => v === text)) throw refuse(400, `${f.label}: this choice is not known.`);
      if (f.type === "ledgerGroup" && text && !same) {
        const group = ledgerGroups.usableGroup(await loadHierarchy(await knownCompany()), text);
        if (f.statement && group.financial_statement !== f.statement) throw refuse(400, `${f.label}: choose a balance sheet group.`);
      }
      out[f.key] = text;
    }
  }
  if (out.Account_code && await m("accounts").exists({ Account_code: out.Account_code, Is_archived: { $ne: true }, ...(doc ? { _id: { $ne: doc._id } } : {}) })) throw refuse(409, "Another account has this code.");
  if (out.parentGroup_uuid !== undefined) {
    const groups = await rowsOf(kind, def);
    const parent = out.parentGroup_uuid ? groups.find((g) => idOf(def, g) === out.parentGroup_uuid) : null;
    if (out.parentGroup_uuid && !parent) throw refuse(400, "The group to put it in was not found.");
    if (parent && doc && String(parent._id) === String(doc._id)) throw refuse(400, "A group cannot be inside itself.");
    if (parent?.parentGroup_uuid) throw refuse(400, `${parent.Item_group} is a sub group already. Choose a main group.`);
    if (parent && doc && groups.some((g) => g.parentGroup_uuid && g.parentGroup_uuid === doc.Item_group_uuid)) throw refuse(400, "This group has sub groups, so it stays a main group.");
    out.parentGroup = parent?.Item_group || "";
  }
  return out;
}

async function checkName(kind, def, name, except) {
  if (name.length < 2) throw refuse(400, "The name needs at least 2 letters.");
  if (kind === "customer-groups" && key(name) === "temp") throw refuse(400, "MIS uses the name Temp itself. Choose another name.");
  const same = (await rowsOf(kind, def)).find((d) => key(d[def.nameField]) === key(name) && String(d._id) !== String(except?._id));
  if (same) throw refuse(409, `${same[def.nameField]} is already in the list.`);
  if (kind === "ledger-accounts") {
    const exact = new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i");
    if (await m("customer").exists({ Customer_name: exact })) throw refuse(409, `${name} is a customer or party and has a ledger already.`);
  }
}

const NORMAL_SIDE = { Asset: "debit", Expense: "debit", Liability: "credit", Income: "credit", Equity: "credit" };

/** Someone must always be able to sign in as an admin. */
async function keepAnAdmin(renamedRoles) {
  const users = await m("users").find({}).select("User_group").lean();
  const isAdmin = (u) => tierFor(renamedRoles.get(key(u.User_group)) ?? u.User_group) >= 4;
  if (users.some((u) => tierFor(u.User_group) >= 4) && !users.some(isAdmin)) throw refuse(409, "At least one user must stay an admin.");
}
/** MIS books new customers, bills and bank entries by the use of a group, so one group of each such use stays. */
const NEEDED = { regular: "new customers", payable: "the people we pay", bank: "our own accounts" };
async function keepAUse(doc, next) {
  const was = meanings.customerPurpose(doc.Customer_group);
  if (!NEEDED[was] || next === was) return;
  const others = (await rowsOf("customer-groups", LISTS["customer-groups"])).filter((d) => String(d._id) !== String(doc._id));
  if (!others.some((d) => meanings.customerPurpose(d.Customer_group) === was)) throw refuse(409, `${doc.Customer_group} is the only group for ${NEEDED[was]}. Give another group that use first.`);
}
const signOut = (group) => m("users").updateMany({ User_group: { $in: [group] } }, { $inc: { Session_version: 1 } });

async function finish(kind) {
  if (kind === "ledger-accounts") registry.invalidateCache();
  await meanings.reload();
}

/**
 * What the ledger group decides about an account: its type and the side of its
 * balance. Checked again inside the lock, so the group cannot go meanwhile.
 */
function followGroup(tree, groupUuid, name, input) {
  const group = tree.get(groupUuid);
  if (!group) throw refuse(400, "This ledger group was not found.");
  const own = ledgerGroups.accountFieldsOf(group);
  if (input.Account_type && input.Account_type !== own.Account_type) throw refuse(400, `The type comes from the group: ${group.group_name} is ${own.Account_type}.`);
  const problem = ledgerGroups.systemLedgerProblem(tree, name, groupUuid);
  if (problem) throw refuse(409, problem);
  return own;
}
/** Work that puts a record in a ledger group; no group can be deleted or moved while it runs. */
const withGroups = async (uses, work) => (uses ? withHierarchyLock(await knownCompany(), work) : atomically(() => work(null)));

async function add(kind, input = {}, actor) {
  const def = defOf(kind);
  const name = clean(input.name);
  await checkName(kind, def, name);
  const doc = { [def.nameField]: name, ...await fieldsToSave(kind, def, input) };
  const people = await peopleToSave(peopleField(def), input);
  if (def.idField !== "_id") doc[def.idField] = uuid();
  if (def.entryList) doc.list = kind;
  if (kind === "task-groups") doc.Id ??= 1;
  if (kind === "ledger-accounts") {
    const last = await m("accounts").findOne({}).sort({ Account_code: -1 }).select("Account_code").lean();
    doc.Account_code ||= Number(last?.Account_code || 1000) + 1;
  }
  let saved;
  try {
    saved = await withGroups(doc.Ledger_group_uuid, async (tree) => {
      if (kind === "ledger-accounts") Object.assign(doc, followGroup(tree, doc.Ledger_group_uuid, name, input));
      else if (tree) ledgerGroups.usableGroup(tree, doc.Ledger_group_uuid);
      const [row] = await m(def.model).create([doc]);
      if (people) await setPeople(peopleField(def), name, people);
      if (kind === "ledger-accounts") await ledgerGroups.recordLedgerMove(tree.companyUuid, { ledger: doc.Account_uuid, from: "", to: doc.Ledger_group_uuid }, actor);
      return row;
    });
  } catch (err) {
    if (err?.code === 11000) throw refuse(409, `${name} is already in the list.`);
    throw err;
  }
  await finish(kind);
  return { id: idOf(def, saved), name };
}

async function change(kind, id, input = {}, actor) {
  const def = defOf(kind);
  await meanings.reload();
  const doc = await findRow(kind, def, id);
  const old = doc[def.nameField];
  const name = input.name === undefined ? old : clean(input.name);
  const renamed = name !== old;
  const set = await fieldsToSave(kind, def, input, doc);
  const people = await peopleToSave(peopleField(def), input);
  const locked = locks(kind, doc);
  if (locked.name && (renamed || (set.Account_type && set.Account_type !== doc.Account_type))) throw refuse(409, locked.name);
  if (renamed) await checkName(kind, def, name, doc);

  let signOutGroup = false;
  if (kind === "user-groups") {
    const was = meanings.accessName(old);
    // A renamed group keeps its rights: the role its old name gave is written down.
    if (renamed && !set.accessAs) set.accessAs = was;
    if (set.accessAs && key(set.accessAs) !== key(was)) {
      await keepAnAdmin(new Map([[key(old), set.accessAs]]));
      signOutGroup = resolveHierarchyRole(normalizeRole(set.accessAs)) !== resolveHierarchyRole(normalizeRole(was));
    }
  }
  if (kind === "customer-groups" && set.purpose) await keepAUse(doc, set.purpose);
  if (kind === "customer-groups" && renamed && !set.purpose) set.purpose = meanings.customerPurpose(old) || "none";
  if (kind === "payment-modes" && renamed && !set.postsTo) set.postsTo = current(kind, def.fields[0], doc);
  if (kind === "ledger-accounts") {
    if (renamed && await m("vendorMaster").exists({ Vendor_name: old })) throw refuse(409, `This is the account of the vendor ${old}. Change the name on the Vendors page.`);
    if (set.Account_type === "") delete set.Account_type;
    if (!set.Ledger_group_uuid && !doc.Ledger_group_uuid && set.Account_type && set.Account_type !== doc.Account_type) set.Normal_balance_side = NORMAL_SIDE[set.Account_type];
    set.Updated_at = new Date();
  }
  const group = set.Ledger_group_uuid ?? doc.Ledger_group_uuid;
  const regroup = Boolean(group) && (set.Ledger_group_uuid !== undefined && set.Ledger_group_uuid !== (doc.Ledger_group_uuid || "") || Boolean(set.Account_type));

  await withGroups(regroup, async (tree) => {
    if (regroup && kind === "ledger-accounts") {
      const own = followGroup(tree, group, old, input);
      if (locked.name && (own.Account_type !== doc.Account_type || own.Normal_balance_side !== (doc.Normal_balance_side || "debit"))) throw refuse(409, locked.name);
      Object.assign(set, own);
      if (group !== doc.Ledger_group_uuid) await ledgerGroups.recordLedgerMove(tree.companyUuid, { ledger: doc.Account_uuid, from: doc.Ledger_group_uuid || "", to: group }, actor);
    } else if (regroup) ledgerGroups.usableGroup(tree, group);
    if (kind === "ledger-accounts" && set.Normal_balance_side && set.Normal_balance_side !== (doc.Normal_balance_side || "debit")) {
      // The same money, counted from the other side. Read again: a posting may have come in between.
      const now = await m("accounts").findOne({ _id: doc._id }).select("Balance").lean();
      set.Balance = -Number(now?.Balance || 0) || 0;
    }
    // The records first and the entry last, so a stop in between can be repeated.
    if (renamed && !def.byId) await repoint(def, old, name);
    if (people) await setPeople(peopleField(def), name, people);
    if (renamed) await repointVisibility(kind, old, name);
    if (renamed && kind === "item-groups") await m("itemgroup").updateMany({ parentGroup_uuid: idOf(def, doc) }, { $set: { parentGroup: name } });
    if (renamed && kind === "ledger-accounts") {
      await m("transaction").updateMany({ "Journal_entry.Account_id": doc.Account_uuid }, { $set: { "Journal_entry.$[row].Account_name": name } }, { arrayFilters: [{ "row.Account_id": doc.Account_uuid }] });
    }
    if (signOutGroup) await signOut(name);
    const extra = renamed && def.entryList ? { nameKey: name.toLowerCase(), was: doc.was || old } : {};
    if (renamed && kind === "ledger-accounts") extra.Account_name_key = key(name);
    await m(def.model).updateOne({ _id: doc._id }, { $set: { [def.nameField]: name, ...set, ...extra } });
  });
  await finish(kind);
  return { id: idOf(def, doc), name };
}

/** Moves the entries of one ledger account to another, balance included. */
async function moveLedger(from, to) {
  const Transaction = m("transaction");
  const lines = (await Transaction.find({ "Journal_entry.Account_id": from.Account_uuid }).select("Journal_entry").lean())
    .flatMap((t) => t.Journal_entry.filter((l) => l.Account_id === from.Account_uuid));
  await Transaction.updateMany({ "Journal_entry.Account_id": from.Account_uuid },
    { $set: { "Journal_entry.$[row].Account_id": to.Account_uuid, "Journal_entry.$[row].Account_name": to.Account_name } },
    { arrayFilters: [{ "row.Account_id": from.Account_uuid }] });
  await registry.applyBalanceMovement({ apply: lines.map((l) => ({ Account_id: to.Account_uuid, Type: l.Type, Amount: l.Amount })) });
  await m("users").updateMany({ AccountID: from.Account_uuid }, { $set: { AccountID: to.Account_uuid } });
}

async function remove(kind, id, moveTo = "") {
  const def = defOf(kind);
  await meanings.reload();
  const doc = await findRow(kind, def, id);
  const name = doc[def.nameField];
  const locked = locks(kind, doc);
  if (locked.delete) throw refuse(409, locked.delete);
  const target = moveTo ? await findRow(kind, def, moveTo) : null;
  if (target && String(target._id) === String(doc._id)) throw refuse(400, "Choose another one to move to.");
  if (kind === "item-groups" && await m("itemgroup").exists({ parentGroup_uuid: idOf(def, doc) })) throw refuse(409, `${name} has sub groups. Move or delete them first.`);
  const used = (await usage(def)).get(key(refValue(def, doc)));
  if (used?.blocking && !target) throw refuse(409, `${name} is used by ${used.parts.join(", ")}. Choose where they should go.`, { inUse: true });
  if (kind === "customer-groups") await keepAUse(doc);
  if (kind === "user-groups" && target) await keepAnAdmin(new Map([[key(name), meanings.accessName(target.User_group)]]));

  await atomically(async () => {
    if (used?.blocking) {
      if (kind === "user-groups" && key(meanings.accessName(name)) !== key(meanings.accessName(target.User_group))) await signOut(name);
      if (kind === "ledger-accounts") await moveLedger(doc, target);
      else await repoint(def, name, target[def.nameField]);
      if (kind === "item-groups") await m("rateCard").updateMany({ itemGroupUuid: idOf(def, doc) }, { $set: { itemGroupUuid: idOf(def, target) } });
    }
    await repointVisibility(kind, name, "");
    await m(def.model).deleteOne({ _id: doc._id });
  });
  await finish(kind);
  return { name, movedTo: target?.[def.nameField] || "" };
}

/** Why a vendor cannot be deleted; empty when nothing uses it. */
async function vendorUses(vendor) {
  if (vendor.In_house) return "This is our own workshop. In-house work is booked on it, so it cannot be deleted.";
  const id = vendor.Vendor_uuid;
  const [jobs, ledger, options, items, orders, purchases] = await Promise.all([
    m("productionJob").countDocuments({ vendor_uuid: id }), m("vendorLedger").countDocuments({ vendor_uuid: id }),
    m("itemOption").countDocuments({ "choices.production.vendorUuid": id }), m("items").countDocuments({ $or: [{ "workSteps.vendorUuid": id }, { preferredVendorUuids: id }] }),
    m("order").countDocuments({ $or: [{ "workRows.assignedVendorCustomerUuid": id }, { "vendorAssignments.vendorUuid": id }] }), m("purchaseOrder").countDocuments({ Vendor_uuid: id }),
  ]);
  const parts = [[jobs, "jobs"], [ledger, "account entries"], [orders, "orders"], [purchases, "purchases"], [options, "add-ons"], [items, "items"]].filter(([n]) => n).map(([n, what]) => `${n} ${what}`);
  return parts.length ? `${vendor.Vendor_name} is used by ${parts.join(", ")}. Switch the vendor off instead of deleting it.` : "";
}

// ---------- First entries ----------

const FIRST = {
  "vendor-services": ["Designing", "Printing", "Lamination", "Cutting", "Binding", "Packing", "Framing", "Installation"],
  "item-work": ["Design", "Printing", "Lamination", "Cutting", "Binding", "Frame", "Fitting", "Packing"],
  units: ["Nos", "Pcs", "Sq Ft", "Set", "Packet", "Box"],
  "account-groups": [...new Set(Object.values(registry.SYSTEM_ACCOUNT_META).map((a) => a.group))],
  "payment-modes": ["Cash", "Bank", "UPI"],
  "user-groups": ["Admin User", "Office User"],
};
const STARTED = "master_lists_v1";
// Lists made after that; each is filled once.
const FIRST_LATER = { "pending-reasons": PENDING_REASONS };

/**
 * Fills the lists once with what the screens offered before, and always adds a
 * name that records already use but the list does not have. An entry staff
 * deleted is never put back.
 */
async function prepareMasterLists() {
  const first = !await AppSetting.exists({ key: STARTED });
  await meanings.reload();
  let added = 0;
  const put = async (kind, def, name) => {
    // The same _id every time: two servers starting together add it once.
    const hash = createHash("sha256").update(`master:${kind}:${key(name)}`).digest("hex").slice(0, 24);
    const doc = { _id: new mongoose.Types.ObjectId(hash), [def.nameField]: name, ...(def.idField === "_id" ? {} : { [def.idField]: uuid() }), ...(def.entryList ? { list: kind } : {}), ...(kind === "task-groups" ? { Id: 1 } : {}) };
    try { await m(def.model).create(doc); added += 1; } catch (err) { if (err?.code !== 11000) throw err; }
  };
  for (const [kind, def] of Object.entries(LISTS)) {
    if (def.byId) continue;
    const have = new Set((await rowsOf(kind, def)).map((d) => key(d[def.nameField])));
    const wanted = first ? [...FIRST[kind] || []] : [];
    const later = FIRST_LATER[kind] && !await AppSetting.exists({ key: `${STARTED}:${kind}` });
    if (later) wanted.push(...FIRST_LATER[kind]);
    if (first && kind === "customer-groups") for (const p of ["regular", "payable", "bank"]) {
      const purposes = [...have].map((n) => meanings.customerPurpose(n));
      if (!purposes.includes(p)) wanted.push(meanings.CUSTOMER_PURPOSES[p].name);
    }
    for (const ref of def.refs.filter((r) => !r.keep)) wanted.push(...await m(ref.model).distinct(ref.path));
    for (const raw of wanted) {
      const name = clean(raw);
      if (name.length < 2 || have.has(key(name)) || (kind === "customer-groups" && key(name) === "temp")) continue;
      have.add(key(name));
      await put(kind, def, name);
    }
    if (later) await AppSetting.upsertSetting({ key: `${STARTED}:${kind}`, value: {}, description: `The list ${def.title} was filled the first time.` });
  }
  if (first) await AppSetting.upsertSetting({ key: STARTED, value: { added }, description: "The master lists were filled the first time; staff look after them now." });
  await meanings.reload();
  return added;
}

module.exports = { read, overview, add, change, remove, vendorUses, prepareMasterLists };
