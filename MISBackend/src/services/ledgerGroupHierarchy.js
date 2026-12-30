// The groups of one company as a tree in memory. A chart of accounts is small,
// so it is read with one query and every question about parents and children is
// answered from that, whatever the depth.

const mongoose = require("mongoose");
const LedgerGroup = require("../repositories/ledgerGroup");
const { AppSetting } = require("../repositories/appSetting");
const { knownCompany } = require("./companyContextService");
const { atomically } = require("../utils/atomically");
const AppError = require("../utils/AppError");
const { NORMAL_BALANCE, RECLASSIFY_SECTIONS } = require("../constants/ledgerGroups");

const SEPARATOR = " > ";
const byOrder = (a, b) => a.display_order - b.display_order || a.group_code.localeCompare(b.group_code, "en", { numeric: true });

class Hierarchy {
  constructor(companyUuid, rows) {
    this.companyUuid = companyUuid;
    this.rows = rows;
    this.byId = new Map(rows.map((r) => [r.group_uuid, r]));
    this.byCode = new Map(rows.map((r) => [r.group_code, r]));
    this.childrenOf = new Map();
    for (const row of [...rows].sort(byOrder)) {
      const parent = this.byId.has(row.parent_group_uuid) ? row.parent_group_uuid : null;
      if (!this.childrenOf.has(parent)) this.childrenOf.set(parent, []);
      this.childrenOf.get(parent).push(row);
    }
  }

  get(id) { return this.byId.get(id) || null; }

  code(code) { return this.byCode.get(code) || null; }

  children(id = null) { return this.childrenOf.get(id) || []; }

  /** From the primary group down to the parent. */
  ancestors(id) {
    const out = [], seen = new Set([id]);
    let row = this.get(this.get(id)?.parent_group_uuid);
    while (row && !seen.has(row.group_uuid)) {
      seen.add(row.group_uuid);
      out.unshift(row);
      row = this.get(row.parent_group_uuid);
    }
    return out;
  }

  /** Every group below, parents before their children. */
  descendants(id) {
    const out = [], stack = [...this.children(id)].reverse(), seen = new Set([id]);
    while (stack.length) {
      const row = stack.pop();
      if (seen.has(row.group_uuid)) continue;
      seen.add(row.group_uuid);
      out.push(row);
      stack.push(...[...this.children(row.group_uuid)].reverse());
    }
    return out;
  }

  /** All groups in the order a tree shows them, with their depth. */
  inOrder() {
    const out = [], stack = this.children(null).map((row) => ({ row, depth: 0 })).reverse();
    while (stack.length) {
      const item = stack.pop();
      out.push(item);
      stack.push(...this.children(item.row.group_uuid).map((row) => ({ row, depth: item.depth + 1 })).reverse());
    }
    return out;
  }

  root(id) { return this.ancestors(id)[0] || this.get(id); }

  path(id) { return this.get(id) ? [...this.ancestors(id), this.get(id)].map((r) => r.group_name).join(SEPARATOR) : ""; }

  /** Whether a group is the system group with this code, or anywhere below it. */
  isUnder(id, code) {
    const system = this.code(code), row = this.get(id);
    if (!row || !system?.is_system_defined) return false;
    return row === system || this.ancestors(id).includes(system);
  }

  byStatement(statement) { return this.inOrder().map((i) => i.row).filter((r) => r.financial_statement === statement); }
}

const loadHierarchy = async (companyUuid) => new Hierarchy(companyUuid, await LedgerGroup.find({ company_uuid: companyUuid }).lean());

/** The id of a system group for code that makes ledgers by itself; "" before the groups exist. */
async function systemGroupId(code) {
  if (!code || mongoose.connection.readyState !== 1) return "";
  const company = await knownCompany();
  if (!company) return "";
  const row = await LedgerGroup.findOne({ company_uuid: company, group_code: code, is_system_defined: true }).select("group_uuid").lean();
  return row?.group_uuid || "";
}

const CLASSIFICATION = ["account_nature", "normal_balance", "financial_statement", "reporting_section", "affects_gross_profit", "balance_based_presentation"];

/** The accounting classification of a group under this parent. The exceptions are explained at MODES. */
function classify(parent, { classification_mode: mode = "INHERIT", account_nature: nature, reporting_section: section } = {}) {
  const own = Object.fromEntries(CLASSIFICATION.map((f) => [f, parent[f]]));
  if (mode !== "RECLASSIFY" && ((nature && nature !== parent.account_nature) || (section && section !== parent.reporting_section))) {
    throw new AppError("The nature and reporting section come from the group above. Choose Reclassify to set others.", 400);
  }
  if (mode === "CONTRA") own.normal_balance = parent.normal_balance === "DEBIT" ? "CREDIT" : "DEBIT";
  if (mode === "RECLASSIFY") {
    if (!RECLASSIFY_SECTIONS[parent.account_nature]) throw new AppError("Only groups of assets and liabilities can be shown somewhere else on the balance sheet.", 400);
    if (!RECLASSIFY_SECTIONS[nature]?.includes(section)) throw new AppError("Choose asset or liability, and a reporting section that belongs to it.", 400);
    Object.assign(own, { account_nature: nature, normal_balance: NORMAL_BALANCE[nature], reporting_section: section });
  }
  return own;
}

const queues = new Map();
const lockKey = (companyUuid) => `ledger_groups_lock:${companyUuid}`;

/**
 * Runs a change of the hierarchy alone and all-or-nothing. Two moves that are
 * each fine can make a circle together (A under B while B goes under A), so a
 * change must check and write while no other one does.
 *
 * Inside a database transaction the lock record makes a second server wait and
 * start over; the queue does the same within this server, also where the
 * database has no transactions. `work` can run more than once.
 */
async function withHierarchyLock(companyUuid, work) {
  const before = queues.get(companyUuid) || Promise.resolve();
  const run = before.then(async () => {
    const key = lockKey(companyUuid);
    try {
      await AppSetting.updateOne({ key }, { $setOnInsert: { value: { changes: 0 }, description: "Lets one change of the ledger groups happen at a time." } }, { upsert: true });
    } catch (err) { if (err?.code !== 11000) throw err; }
    return atomically(async () => {
      await AppSetting.updateOne({ key }, { $inc: { "value.changes": 1 } });
      return work(await loadHierarchy(companyUuid));
    });
  });
  const settled = run.catch(() => {});
  queues.set(companyUuid, settled);
  settled.then(() => { if (queues.get(companyUuid) === settled) queues.delete(companyUuid); });
  return run;
}

module.exports = { CLASSIFICATION, classify, Hierarchy, loadHierarchy, systemGroupId, withHierarchyLock, SEPARATOR };
