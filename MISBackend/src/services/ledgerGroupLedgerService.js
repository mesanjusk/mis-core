// The ledgers of the ledger groups.
//
// A ledger is a row of Accounts (cash, rent, sales) or a party of Customers. An
// account names its group itself. A party has its own group only when someone
// chose one; otherwise it follows its customer group, and that follows its use:
// ordinary customers are Sundry Debtors, people we pay are Sundry Creditors.
// A party that fits neither is reported as unassigned, never guessed.

const Accounts = require("../repositories/accounts");
const Customers = require("../repositories/customer");
const Customergroup = require("../repositories/customergroup");
const ListEntry = require("../repositories/listEntry");
const Transaction = require("../repositories/transaction");
const LedgerGroupAudit = require("../repositories/ledgerGroupAudit");
const AppError = require("../utils/AppError");
const meanings = require("../utils/listMeanings");
const { CODES, LEDGER_CATEGORIES, LEGACY_GROUPS, ACCOUNT_TYPE, nameKey } = require("../constants/ledgerGroups");
const { loadHierarchy, withHierarchyLock } = require("./ledgerGroupHierarchy");
const { SYSTEM_ACCOUNT_META } = require("./accountRegistry");

const PARTY_GROUP = { regular: CODES.SUNDRY_DEBTORS, payable: CODES.SUNDRY_CREDITORS };
const active = { Is_archived: { $ne: true } };
const systemMeta = (name) => (Object.prototype.hasOwnProperty.call(SYSTEM_ACCOUNT_META, nameKey(name)) ? SYSTEM_ACCOUNT_META[nameKey(name)] : null);

/** Ledger group chosen for each customer group: name -> id. */
const chosenForParties = async () => new Map((await Customergroup.find({ Ledger_group_uuid: { $nin: ["", null] } }).select("Customer_group Ledger_group_uuid").lean())
  .map((g) => [nameKey(g.Customer_group), g.Ledger_group_uuid]));

function partyGroup(tree, party, chosen) {
  const own = tree.get(party.Ledger_group_uuid) || tree.get(chosen.get(nameKey(party.Customer_group)));
  return own || tree.code(PARTY_GROUP[meanings.customerPurpose(party.Customer_group)]) || null;
}

/** How many ledgers are directly in each group: id -> { accounts, archived, parties }. */
async function linksByGroup(tree) {
  const out = new Map();
  const count = (id, what, n) => {
    if (!out.has(id)) out.set(id, { accounts: 0, archived: 0, parties: 0 });
    out.get(id)[what] += n;
  };
  const accounts = await Accounts.aggregate([
    { $match: { Ledger_group_uuid: { $nin: ["", null] } } },
    { $group: { _id: { group: "$Ledger_group_uuid", archived: { $eq: ["$Is_archived", true] } }, n: { $sum: 1 } } },
  ]);
  for (const a of accounts) if (tree.get(a._id.group)) count(a._id.group, a._id.archived ? "archived" : "accounts", a.n);
  const chosen = await chosenForParties();
  const parties = await Customers.aggregate([{ $group: { _id: { Customer_group: "$Customer_group", Ledger_group_uuid: "$Ledger_group_uuid" }, n: { $sum: 1 } } }]);
  for (const p of parties) {
    const group = partyGroup(tree, p._id, chosen);
    if (group) count(group.group_uuid, "parties", p.n);
  }
  return out;
}

const customerGroupsUsing = async (groupUuid) => (await Customergroup.find({ Ledger_group_uuid: groupUuid }).select("Customer_group").lean()).map((g) => g.Customer_group);

/** Every ledger with the one group it is in: id -> { group, name, kind }. `group` is null when unassigned. */
async function ledgerIndex(tree) {
  await meanings.ensureFresh();
  const chosen = await chosenForParties();
  const out = new Map();
  const parties = await Customers.find({}).select("Customer_uuid Customer_name Customer_group Ledger_group_uuid").lean();
  for (const p of parties) if (p.Customer_uuid) out.set(p.Customer_uuid, { group: partyGroup(tree, p, chosen), name: p.Customer_name, kind: "party" });
  const accounts = await Accounts.find({}).select("Account_uuid Account_name Ledger_group_uuid Is_archived Replaced_by_customer_uuid").lean();
  for (const a of accounts) {
    if (out.has(a.Account_uuid)) continue;
    // Old entries may still name an account a party took over: they are the party's.
    const party = a.Is_archived ? out.get(a.Replaced_by_customer_uuid) : null;
    out.set(a.Account_uuid, { group: party?.group || tree.get(a.Ledger_group_uuid), name: a.Account_name, kind: "account", archived: Boolean(a.Is_archived) });
  }
  return out;
}

/** The ids of all ledgers in a group and the groups below it, each once. */
async function ledgerIdsUnder(companyUuid, groupUuid) {
  const tree = await loadHierarchy(companyUuid);
  const wanted = new Set([groupUuid, ...tree.descendants(groupUuid).map((g) => g.group_uuid)]);
  return [...await ledgerIndex(tree)].filter(([, l]) => l.group && wanted.has(l.group.group_uuid)).map(([id]) => id);
}

/** The group of one ledger, or null. */
async function groupOfLedger(tree, ledgerUuid) {
  await meanings.ensureFresh();
  const party = await Customers.findOne({ Customer_uuid: ledgerUuid }).select("Customer_group Ledger_group_uuid").lean();
  if (party) return partyGroup(tree, party, await chosenForParties());
  const account = await Accounts.findOne({ Account_uuid: ledgerUuid }).select("Ledger_group_uuid").lean();
  return tree.get(account?.Ledger_group_uuid);
}

/** CUSTOMER, SUPPLIER, BANK … by the system group a ledger is under at any depth; null when none. */
async function ledgerCategory(companyUuid, ledgerUuid) {
  const tree = await loadHierarchy(companyUuid);
  const group = await groupOfLedger(tree, ledgerUuid);
  return Object.keys(LEDGER_CATEGORIES).find((c) => tree.isUnder(group?.group_uuid, LEDGER_CATEGORIES[c])) || null;
}

/**
 * Where a balance is shown. `net` is debit minus credit. Most groups stay in
 * their section whatever the sign; a bank, a branch or suspense moves to the
 * side its balance is on.
 */
function presentation(group, net) {
  const { financial_statement: statement, account_nature: nature, reporting_section: section } = group;
  if (!group.balance_based_presentation || !net) return { statement, nature, section };
  const own = net > 0 ? "ASSET" : "LIABILITY";
  if (own === nature || !["CURRENT_ASSETS", "NON_CURRENT_ASSETS", "CURRENT_LIABILITIES", "NON_CURRENT_LIABILITIES"].includes(section)) return { statement, nature: own, section };
  return { statement, nature: own, section: net > 0 ? "CURRENT_ASSETS" : "CURRENT_LIABILITIES" };
}

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Debit and credit of every group for a period, from the entries themselves.
 * Each ledger counts in one group (`own`), and that is added once to each group
 * above it (`total`), so the totals of the primary groups and `unassigned` add
 * up to all entries. Never add the totals of a group and its subgroup.
 */
async function groupBalances(companyUuid, { from, to } = {}) {
  const tree = await loadHierarchy(companyUuid);
  const ledgers = await ledgerIndex(tree);
  const date = { ...(from ? { $gte: new Date(from) } : {}), ...(to ? { $lte: new Date(to) } : {}) };
  const sums = await Transaction.aggregate([
    ...(from || to ? [{ $match: { Transaction_date: date } }] : []),
    { $unwind: "$Journal_entry" },
    { $group: { _id: { id: "$Journal_entry.Account_id", type: { $toLower: "$Journal_entry.Type" } }, amount: { $sum: "$Journal_entry.Amount" } } },
  ]);
  const zero = () => ({ debit: 0, credit: 0 });
  const groups = new Map(tree.rows.map((g) => [g.group_uuid, { group: g, own: zero(), total: zero() }]));
  const unassigned = { ...zero(), ledgers: new Set() };
  for (const { _id, amount } of sums) {
    const side = _id.type === "debit" ? "debit" : "credit";
    const group = ledgers.get(_id.id)?.group;
    if (!group) { unassigned[side] += amount; unassigned.ledgers.add(_id.id); continue; }
    groups.get(group.group_uuid).own[side] += amount;
    for (const g of [...tree.ancestors(group.group_uuid), group]) groups.get(g.group_uuid).total[side] += amount;
  }
  const done = (v) => ({ debit: round2(v.debit), credit: round2(v.credit), net: round2(v.debit - v.credit) });
  return {
    groups: tree.inOrder().map(({ row }) => {
      const { own, total } = groups.get(row.group_uuid);
      return { group_id: row.group_uuid, group_code: row.group_code, parent_group_id: row.parent_group_uuid, own: done(own), total: done(total), shown_as: presentation(row, round2(total.debit - total.credit)) };
    }),
    unassigned: { ...done(unassigned), ledger_ids: [...unassigned.ledgers] },
  };
}

// ---------- Older ledgers ----------

/** The account fields a group decides: { Account_type, Normal_balance_side }. */
const accountFieldsOf = (group) => ({ Account_type: ACCOUNT_TYPE[group.account_nature], Normal_balance_side: group.normal_balance.toLowerCase() });

/** Why an account MIS posts to by itself cannot be in this group; "" when it can. */
function systemLedgerProblem(tree, accountName, groupUuid) {
  const meta = systemMeta(accountName);
  if (!meta || tree.isUnder(groupUuid, meta.ledger_group)) return "";
  return `MIS posts to ${accountName} by itself, so it stays under ${tree.code(meta.ledger_group)?.group_name || "its group"}.`;
}

/**
 * What to do with each account that has no group yet. Reads only.
 *   mapped     one group is certain
 *   ambiguous  the old group fits several
 *   conflict   the group is known but the type of the ledger says otherwise
 *   unmapped   nothing says where it belongs
 */
async function planAccounts(tree) {
  // An old group staff renamed is still known by its first name.
  const renamed = new Map((await ListEntry.find({ list: "account-groups", was: { $ne: "" } }).select("name was").lean()).map((e) => [nameKey(e.name), nameKey(e.was)]));
  const accounts = await Accounts.find({ ...active, Ledger_group_uuid: { $in: ["", null] } }).sort({ Account_code: 1 }).lean();
  return accounts.map((a) => {
    const old = nameKey(a.Account_group), first = renamed.get(old) || old;
    const meta = systemMeta(a.Account_name);
    const byName = tree.rows.filter((g) => g.is_active && old && g.group_name_key === old);
    const codes = meta ? [meta.ledger_group] : Object.prototype.hasOwnProperty.call(LEGACY_GROUPS, first) ? LEGACY_GROUPS[first] : [];
    const options = byName.length ? byName : codes.map((c) => tree.code(c)).filter(Boolean);
    const fits = options.filter((g) => {
      const own = accountFieldsOf(g);
      return own.Account_type === a.Account_type && own.Normal_balance_side === (a.Normal_balance_side || "debit");
    });
    const row = {
      ledger_id: a.Account_uuid, ledger_name: a.Account_name, ledger_kind: "account", account_type: a.Account_type, old_group: a.Account_group || "",
      suggestions: (fits.length ? fits : options).map((g) => ({ id: g.group_uuid, path: tree.path(g.group_uuid) })),
    };
    if (!options.length) return { ...row, status: "unmapped", reason: row.old_group ? `The old group ${row.old_group} has no matching ledger group.` : "It has no old group." };
    if (!fits.length) return { ...row, status: "conflict", reason: `It is kept as ${a.Account_type}, but ${options.map((g) => g.group_name).join(" / ")} says otherwise.` };
    // One that fits by its type alone is still a guess when the old group meant several.
    if (options.length > 1) return { ...row, status: "ambiguous", reason: `The old group ${row.old_group} can be ${options.map((g) => g.group_name).join(" or ")}.` };
    return { ...row, status: "mapped", reason: "" };
  });
}

/** Parties no rule places, such as those of our own bank and cash accounts. */
async function planParties(tree) {
  const chosen = await chosenForParties();
  const parties = await Customers.find({}).select("Customer_uuid Customer_name Customer_group Ledger_group_uuid").sort({ Customer_name: 1 }).lean();
  return parties.filter((p) => p.Customer_uuid && !partyGroup(tree, p, chosen)).map((p) => {
    const bank = meanings.customerPurpose(p.Customer_group) === "bank";
    const options = bank ? [CODES.BANK, CODES.CASH].map((c) => tree.code(c)).filter(Boolean) : [];
    return {
      ledger_id: p.Customer_uuid, ledger_name: p.Customer_name, ledger_kind: "party", account_type: "", old_group: p.Customer_group,
      status: bank ? "ambiguous" : "unmapped",
      reason: bank ? "It is one of our own accounts: bank or cash." : `The customer group ${p.Customer_group} has no ledger group.`,
      suggestions: options.map((g) => ({ id: g.group_uuid, path: tree.path(g.group_uuid) })),
    };
  });
}

async function mappingPlan(companyUuid) {
  await meanings.ensureFresh();
  const tree = await loadHierarchy(companyUuid);
  if (!tree.rows.length) throw new AppError("The ledger groups are not set up yet.", 409);
  const rows = [...await planAccounts(tree), ...await planParties(tree)];
  const summary = { mapped: 0, ambiguous: 0, conflict: 0, unmapped: 0 };
  for (const r of rows) summary[r.status] += 1;
  return { summary, rows };
}

/** Saves the certain ones of the plan. Only the link is written; type, balance and entries stay. */
async function applyMapping(companyUuid, actor) {
  await meanings.ensureFresh();
  return withHierarchyLock(companyUuid, async (tree) => {
    const sure = (await planAccounts(tree)).filter((r) => r.status === "mapped");
    for (const r of sure) await Accounts.updateOne({ Account_uuid: r.ledger_id, Ledger_group_uuid: { $in: ["", null] } }, { $set: { Ledger_group_uuid: r.suggestions[0].id } });
    if (sure.length) {
      await LedgerGroupAudit.create({ company_uuid: companyUuid, action: "map_ledgers", actor: actor.userName, actor_id: actor.id || "", after: { ledgers: sure.map((r) => ({ ledger: r.ledger_id, group: r.suggestions[0].id })) } });
    }
    return { mapped: sure.length };
  });
}

/** A group a ledger may be put in now. */
function usableGroup(tree, groupUuid) {
  const group = tree.get(groupUuid);
  if (!group) throw new AppError("This ledger group was not found.", 400);
  if (!group.is_active) throw new AppError(`${group.group_name} is switched off. Choose another group.`, 409);
  return group;
}

/** Puts one ledger in a group. */
async function assignLedger(companyUuid, ledgerUuid, groupUuid, actor) {
  const party = await Customers.findOne({ Customer_uuid: ledgerUuid }).select("Customer_uuid").lean();
  // An account has more rules (its type and the side of its balance): they are with the other changes of an account.
  if (!party) {
    await require("./masterListsService").change("ledger-accounts", ledgerUuid, { Ledger_group_uuid: groupUuid }, actor);
  } else {
    await withHierarchyLock(companyUuid, async (tree) => {
      const group = usableGroup(tree, groupUuid);
      if (group.financial_statement !== "BALANCE_SHEET") throw new AppError("A customer or party belongs in a balance sheet group.", 400);
      const before = await Customers.findOne({ Customer_uuid: ledgerUuid }).select("Ledger_group_uuid").lean();
      await Customers.updateOne({ Customer_uuid: ledgerUuid }, { $set: { Ledger_group_uuid: groupUuid } });
      await recordLedgerMove(companyUuid, { ledger: ledgerUuid, from: before?.Ledger_group_uuid || "", to: groupUuid }, actor);
    });
  }
  const tree = await loadHierarchy(companyUuid);
  return { ledger_id: ledgerUuid, ledger_group_id: groupUuid, path: tree.path(groupUuid) };
}

const recordLedgerMove = (companyUuid, { ledger, from, to }, actor) => LedgerGroupAudit.create({
  company_uuid: companyUuid, group_uuid: to || from, action: "ledger", actor: actor?.userName || "system", actor_id: actor?.id || "", before: { ledger, group: from }, after: { ledger, group: to },
});

module.exports = {
  chosenForParties, partyGroup, linksByGroup, customerGroupsUsing, ledgerIdsUnder, groupOfLedger, ledgerCategory, presentation, groupBalances,
  accountFieldsOf, systemLedgerProblem, systemMeta, usableGroup, mappingPlan, applyMapping, assignLedger, recordLedgerMove,
};
