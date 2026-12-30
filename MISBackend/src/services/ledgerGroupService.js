// The Ledger Group master: reading, adding, changing and deleting groups, and
// the questions reports ask about them. Everything takes the company first.

const LedgerGroup = require("../repositories/ledgerGroup");
const LedgerGroupAudit = require("../repositories/ledgerGroupAudit");
const AppError = require("../utils/AppError");
const meanings = require("../utils/listMeanings");
const { RESERVED_CODES, LEDGER_CATEGORIES, nameKey } = require("../constants/ledgerGroups");
const { CLASSIFICATION, classify, loadHierarchy, withHierarchyLock } = require("./ledgerGroupHierarchy");
const ledgers = require("./ledgerGroupLedgerService");
const { SYSTEM_ACCOUNT_META } = require("./accountRegistry");
const Accounts = require("../repositories/accounts");

const none = { accounts: 0, archived: 0, parties: 0 };
const POSTED_BY_MIS = new Set(Object.values(SYSTEM_ACCOUNT_META).map((a) => a.ledger_group));
const escape = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A group as the API sends it. */
function view(tree, row, links) {
  const parent = tree.get(row.parent_group_uuid);
  const l = links?.get(row.group_uuid) || none;
  return {
    id: row.group_uuid, group_code: row.group_code, group_name: row.group_name, alias: row.alias,
    parent_group_id: row.parent_group_uuid, parent_group_name: parent?.group_name || null, path: tree.path(row.group_uuid),
    account_nature: row.account_nature, normal_balance: row.normal_balance, financial_statement: row.financial_statement, reporting_section: row.reporting_section,
    affects_gross_profit: row.affects_gross_profit, balance_based_presentation: row.balance_based_presentation, classification_mode: row.classification_mode,
    is_primary: !row.parent_group_uuid, is_system_defined: row.is_system_defined, is_active: row.is_active,
    display_order: row.display_order, description: row.description, company_id: row.company_uuid,
    child_count: tree.children(row.group_uuid).length, ...(links ? { ledger_count: l.accounts + l.parties } : {}),
    created_by: row.created_by, updated_by: row.updated_by, created_at: row.created_at, updated_at: row.updated_at,
  };
}

const need = (tree, id) => {
  const row = tree.get(id);
  // The same answer for another company's group: nobody learns that it exists.
  if (!row) throw new AppError("This ledger group was not found.", 404);
  return row;
};

async function load(companyUuid) {
  await meanings.ensureFresh();
  const tree = await loadHierarchy(companyUuid);
  return { tree, links: await ledgers.linksByGroup(tree) };
}

// ---------- Reading ----------

async function list(companyUuid, { search, page, limit, sort_by: sortBy, sort_order: sortOrder, parent_group_id: parent, account_nature, financial_statement, group_type: type, origin, is_active } = {}) {
  const { tree, links } = await load(companyUuid);
  const filter = {
    company_uuid: companyUuid,
    ...(parent ? { parent_group_uuid: parent } : type ? { parent_group_uuid: type === "primary" ? null : { $ne: null } } : {}),
    ...(account_nature ? { account_nature } : {}), ...(financial_statement ? { financial_statement } : {}),
    ...(origin ? { is_system_defined: origin === "system" } : {}), ...(is_active === undefined ? {} : { is_active }),
  };
  const text = String(search || "").trim();
  if (text) {
    const like = { $regex: escape(text).replace(/\s+/g, "\\s+"), $options: "i" };
    filter.$or = [{ group_name: like }, { group_code: like }, { alias: like }];
  }
  const field = sortBy || "group_code", size = limit || 50, at = page || 1;
  const total = await LedgerGroup.countDocuments(filter);
  // Codes are words of digits: 2000 comes before 10000.
  const rows = await LedgerGroup.find(filter).collation({ locale: "en", numericOrdering: true }).sort({ [field]: sortOrder === "desc" ? -1 : 1, group_uuid: 1 }).skip((at - 1) * size).limit(size).lean();
  return { rows: rows.map((r) => view(tree, r, links)), pagination: { page: at, limit: size, total, pages: Math.ceil(total / size) } };
}

async function tree(companyUuid, { activeOnly = false } = {}) {
  const { tree: t, links } = await load(companyUuid);
  const nodes = new Map(), top = [];
  for (const { row } of t.inOrder()) {
    const parent = nodes.get(row.parent_group_uuid);
    // Below a group that is left out, everything is left out.
    if (activeOnly && (!row.is_active || (t.get(row.parent_group_uuid) && !parent))) continue;
    const node = { ...view(t, row, links), children: [] };
    nodes.set(row.group_uuid, node);
    (parent ? parent.children : top).push(node);
  }
  return top;
}

/** Small rows for the ledger forms, in tree order. `under`: only this system group and what is below it. */
async function dropdown(companyUuid, { under, includeInactive = false } = {}) {
  const t = await loadHierarchy(companyUuid);
  return t.inOrder().filter(({ row }) => (includeInactive || row.is_active) && (!under || t.isUnder(row.group_uuid, under))).map(({ row, depth }) => ({
    id: row.group_uuid, group_name: row.group_name, group_code: row.group_code, parent_group_id: row.parent_group_uuid, parent_group_name: t.get(row.parent_group_uuid)?.group_name || null,
    path: t.path(row.group_uuid), depth, account_nature: row.account_nature, normal_balance: row.normal_balance, financial_statement: row.financial_statement,
    reporting_section: row.reporting_section, affects_gross_profit: row.affects_gross_profit,
  }));
}

async function get(companyUuid, id) {
  const { tree: t, links } = await load(companyUuid);
  return view(t, need(t, id), links);
}

const related = (pick) => async (companyUuid, id) => {
  const { tree: t, links } = await load(companyUuid);
  need(t, id);
  return pick(t, id).map((r) => view(t, r, links));
};
const children = related((t, id) => t.children(id));
const ancestors = related((t, id) => t.ancestors(id));
const descendants = related((t, id) => t.descendants(id));

// ---------- Changing ----------

const snapshot = (row) => (row ? Object.fromEntries(["group_code", "group_name", "alias", "parent_group_uuid", ...CLASSIFICATION, "classification_mode", "is_system_defined", "is_active", "display_order", "description"].map((f) => [f, row[f]])) : null);
const audit = (companyUuid, action, actor, before, after) => LedgerGroupAudit.create({
  company_uuid: companyUuid, group_uuid: (after || before).group_uuid, action, actor: actor?.userName || "system", actor_id: actor?.id || "", before: snapshot(before), after: snapshot(after),
});

function checkName(t, name, except) {
  if (!nameKey(name)) throw new AppError("Group name is required.", 400);
  const same = t.rows.find((r) => r.group_name_key === nameKey(name) && r.group_uuid !== except);
  if (same) throw new AppError(`${same.group_name} is already a ledger group (${t.path(same.group_uuid)}).`, 409);
}

function parentFor(t, id) {
  const parent = t.get(id);
  if (!parent) throw new AppError("Choose the group it goes under.", 400);
  if (!parent.is_active) throw new AppError(`${parent.group_name} is switched off. Choose another group.`, 409);
  return parent;
}

/** The next free code under a parent: 2060-01, 2060-02, and 2060-01-01 below the first. */
function nextCode(t, parent) {
  // Codes grow with each level; a very deep one starts again from its system group.
  const nearest = [...t.ancestors(parent.group_uuid)].reverse().find((g) => g.is_system_defined);
  const base = parent.group_code.length <= 30 || !nearest ? parent.group_code.slice(0, 30) : `${nearest.group_code}-X`;
  for (let n = 1; ; n += 1) {
    const code = `${base}-${String(n).padStart(2, "0")}`;
    if (!t.code(code) && !RESERVED_CODES.has(code)) return code;
  }
}

/** Two servers without the lock (or an older index) still cannot save the same name or code. */
async function saved(work) {
  try { return await work(); } catch (err) {
    if (err?.code === 11000) throw new AppError("A ledger group with this name or code exists already.", 409);
    throw err;
  }
}

async function create(companyUuid, input, actor) {
  const id = await saved(() => withHierarchyLock(companyUuid, async (t) => {
    checkName(t, input.group_name);
    const parent = parentFor(t, input.parent_group_id);
    const code = String(input.group_code || "").trim().toUpperCase() || nextCode(t, parent);
    if (t.code(code)) throw new AppError(`The code ${code} is used by ${t.code(code).group_name}.`, 409);
    if (RESERVED_CODES.has(code)) throw new AppError(`The code ${code} is kept for a group of MIS. Choose another code.`, 409);
    const mode = input.classification_mode || "INHERIT";
    const row = (await LedgerGroup.create({
      company_uuid: companyUuid, group_code: code, group_name: input.group_name, alias: input.alias, parent_group_uuid: parent.group_uuid,
      classification_mode: mode, ...classify(parent, { ...input, classification_mode: mode }), is_active: input.is_active !== false, description: input.description,
      display_order: input.display_order ?? Math.max(0, ...t.children(parent.group_uuid).map((g) => g.display_order)) + 10,
      created_by: actor.userName, updated_by: actor.userName,
    })).toObject();
    await audit(companyUuid, "create", actor, null, row);
    return row.group_uuid;
  }));
  return get(companyUuid, id);
}

const SYSTEM_EDITABLE = new Set(["alias", "description"]);

/** Ledgers MIS posts to by itself must stay under their system group, also when a group above them moves. */
async function checkSystemLedgers(t, moved, newParent) {
  const inside = [moved, ...t.descendants(moved.group_uuid)].map((g) => g.group_uuid);
  const accounts = await Accounts.find({ Ledger_group_uuid: { $in: inside }, Is_archived: { $ne: true } }).select("Account_name").lean();
  for (const { Account_name: name } of accounts) {
    const problem = ledgers.systemLedgerProblem(t, name, newParent.group_uuid);
    if (problem) throw new AppError(`${moved.group_name} cannot move there. ${problem}`, 409);
  }
}

async function update(companyUuid, id, input, actor) {
  await meanings.ensureFresh();
  await saved(() => withHierarchyLock(companyUuid, async (t) => {
    const row = need(t, id);
    const now = { ...row, parent_group_id: row.parent_group_uuid };
    const changed = Object.keys(input).filter((f) => input[f] !== undefined && input[f] !== now[f]);
    if (!changed.length) return;
    if (row.is_system_defined && changed.some((f) => !SYSTEM_EDITABLE.has(f))) throw new AppError(`${row.group_name} is a group of MIS. Only its alias and description can be changed.`, 409);

    const set = { updated_by: actor.userName, updated_at: new Date() };
    for (const f of ["alias", "description", "display_order"]) if (changed.includes(f)) set[f] = input[f];
    if (changed.includes("group_name")) {
      checkName(t, input.group_name, id);
      Object.assign(set, { group_name: input.group_name.trim().replace(/\s+/g, " "), group_name_key: nameKey(input.group_name) });
    }

    const below = [];
    if (["parent_group_id", "classification_mode", "account_nature", "reporting_section"].some((f) => changed.includes(f))) {
      let parent = t.get(row.parent_group_uuid);
      if (changed.includes("parent_group_id")) {
        if (input.parent_group_id === id) throw new AppError("A group cannot be under itself.", 400);
        if (t.descendants(id).some((g) => g.group_uuid === input.parent_group_id)) throw new AppError("A group cannot go under one of its own subgroups.", 400);
        parent = parentFor(t, input.parent_group_id);
        await checkSystemLedgers(t, row, parent);
        set.parent_group_uuid = parent.group_uuid;
      }
      const mode = input.classification_mode ?? row.classification_mode;
      const own = { classification_mode: mode, account_nature: input.account_nature ?? (mode === "RECLASSIFY" ? row.account_nature : undefined), reporting_section: input.reporting_section ?? (mode === "RECLASSIFY" ? row.reporting_section : undefined) };
      Object.assign(set, { classification_mode: own.classification_mode }, classify(parent, own));
      // What the group is, everything below it becomes.
      const after = new Map([[id, { ...row, ...set }]]);
      for (const g of t.descendants(id)) {
        const next = classify(after.get(g.parent_group_uuid), g.classification_mode === "RECLASSIFY" ? g : { classification_mode: g.classification_mode });
        after.set(g.group_uuid, { ...g, ...next });
        if (CLASSIFICATION.some((f) => next[f] !== g[f])) below.push({ g, next });
      }
      // A ledger keeps the side its balance is counted on, so its group may not turn around under it.
      const turned = [{ g: row, next: set }, ...below].filter(({ g, next }) => ["account_nature", "normal_balance", "financial_statement"].some((f) => next[f] !== g[f]));
      if (turned.length) {
        const links = await ledgers.linksByGroup(t);
        const used = turned.find(({ g }) => Object.values(links.get(g.group_uuid) || none).some(Boolean));
        if (used) throw new AppError(`${used.g.group_name} has ledgers, and this would change what kind of account they are. Move the ledgers first.`, 409);
      }
    }

    await LedgerGroup.updateOne({ company_uuid: companyUuid, group_uuid: id }, { $set: set });
    await audit(companyUuid, "edit", actor, row, { ...row, ...set });
    for (const { g, next } of below) {
      await LedgerGroup.updateOne({ company_uuid: companyUuid, group_uuid: g.group_uuid }, { $set: { ...next, updated_by: actor.userName, updated_at: new Date() } });
      await audit(companyUuid, "edit", actor, g, { ...g, ...next });
    }
  }));
  return get(companyUuid, id);
}

async function setStatus(companyUuid, id, isActive, actor) {
  await meanings.ensureFresh();
  await withHierarchyLock(companyUuid, async (t) => {
    const row = need(t, id);
    if (row.is_active === isActive) return;
    if (isActive) {
      const off = t.ancestors(id).find((g) => !g.is_active);
      if (off) throw new AppError(`${off.group_name} is switched off. Switch it on first.`, 409);
    } else {
      if (row.is_system_defined && POSTED_BY_MIS.has(row.group_code)) throw new AppError(`MIS posts to ledgers of ${row.group_name} by itself, so it stays on.`, 409);
      if (t.children(id).some((g) => g.is_active)) throw new AppError(`${row.group_name} has active subgroups. Switch them off first.`, 409);
      const links = (await ledgers.linksByGroup(t)).get(id) || none;
      if (links.accounts + links.parties) throw new AppError(`${row.group_name} has ${links.accounts + links.parties} ledgers. Move them to another group first.`, 409);
      const parties = await ledgers.customerGroupsUsing(id);
      if (parties.length) throw new AppError(`The customer group ${parties[0]} uses ${row.group_name}. Change that first.`, 409);
    }
    await LedgerGroup.updateOne({ company_uuid: companyUuid, group_uuid: id }, { $set: { is_active: isActive, updated_by: actor.userName, updated_at: new Date() } });
    await audit(companyUuid, "status", actor, row, { ...row, is_active: isActive });
  });
  return get(companyUuid, id);
}

async function remove(companyUuid, id, actor) {
  await meanings.ensureFresh();
  return withHierarchyLock(companyUuid, async (t) => {
    const row = need(t, id);
    if (row.is_system_defined) throw new AppError(`${row.group_name} is a group of MIS and cannot be deleted.`, 409);
    if (t.children(id).length) throw new AppError(`${row.group_name} has subgroups. Move or delete them first.`, 409);
    const links = (await ledgers.linksByGroup(t)).get(id) || none;
    const count = links.accounts + links.archived + links.parties;
    if (count) throw new AppError(`${row.group_name} has ${count} ledgers. Move them to another group first.`, 409);
    const parties = await ledgers.customerGroupsUsing(id);
    if (parties.length) throw new AppError(`The customer group ${parties[0]} uses ${row.group_name}. Change that first.`, 409);
    await LedgerGroup.deleteOne({ company_uuid: companyUuid, group_uuid: id });
    await audit(companyUuid, "delete", actor, row, null);
    return { id, group_name: row.group_name };
  });
}

// ---------- For reports and other modules ----------

const ids = (rows) => rows.map((r) => r.group_uuid);
const descendantIds = async (companyUuid, id) => ids((await loadHierarchy(companyUuid)).descendants(id));
const ancestorIds = async (companyUuid, id) => ids((await loadHierarchy(companyUuid)).ancestors(id));
const rootOf = async (companyUuid, id) => (await loadHierarchy(companyUuid)).root(id);
const pathOf = async (companyUuid, id) => (await loadHierarchy(companyUuid)).path(id);
const belongsToSystemGroup = async (companyUuid, id, code) => (await loadHierarchy(companyUuid)).isUnder(id, code);
const byStatement = async (companyUuid, statement) => (await loadHierarchy(companyUuid)).byStatement(statement);
/** The classification a group works with; with a balance, also where that balance is shown. */
async function effectiveClassification(companyUuid, id, net = 0) {
  const row = need(await loadHierarchy(companyUuid), id);
  return { ...Object.fromEntries(CLASSIFICATION.map((f) => [f, row[f]])), classification_mode: row.classification_mode, shown_as: ledgers.presentation(row, net) };
}

module.exports = {
  LEDGER_CATEGORIES, list, tree, dropdown, get, children, ancestors, descendants, create, update, setStatus, remove,
  descendantIds, ancestorIds, rootOf, pathOf, belongsToSystemGroup, byStatement, effectiveClassification,
};
