// Gives a company its ledger groups. Every call only adds what is missing: a
// group that is there is never changed, and one that cannot be added because
// staff use its name is reported instead.

const { createHash } = require("crypto");
const LedgerGroup = require("../repositories/ledgerGroup");
const LedgerGroupAudit = require("../repositories/ledgerGroupAudit");
const { SYSTEM_GROUPS, EXTENDED_GROUPS, NORMAL_BALANCE, nameKey } = require("../constants/ledgerGroups");
const { Hierarchy, loadHierarchy, withHierarchyLock, classify, CLASSIFICATION } = require("./ledgerGroupHierarchy");
const { currentCompany } = require("./companyContextService");
const logger = require("../utils/logger");

const SYSTEM = { userName: "system", id: "" };

// The same id every time, so two servers starting together add a group once.
const seededId = (companyUuid, code) => `lg_${createHash("sha256").update(`${companyUuid}:${code}`).digest("hex").slice(0, 32)}`;

const ownClassification = (def) => ({
  classification_mode: "INHERIT", account_nature: def.nature, normal_balance: NORMAL_BALANCE[def.nature], financial_statement: def.statement,
  reporting_section: def.section, affects_gross_profit: def.grossProfit, balance_based_presentation: def.balanceBased,
});

/** Adds the missing ones of `defs`. A parent must come before its children. */
async function addMissing(start, defs, { system, actor }) {
  let tree = start;
  const report = { created: [], existing: [], conflicts: [] };
  const found = new Map(); // code -> the group that stands for it
  const conflict = (def, reason, row) => report.conflicts.push({ group_code: def.code, group_name: def.name, reason, existing_group_id: row?.group_uuid || null });

  for (const [index, def] of defs.entries()) {
    const known = tree.code(def.code);
    if (known && (known.is_system_defined || !system)) { found.set(def.code, known); report.existing.push(def.code); continue; }
    if (known) { conflict(def, `The code ${def.code} is used by ${known.group_name}.`, known); continue; }

    const parent = def.parent ? found.get(def.parent) || tree.code(def.parent) : null;
    if (def.parent && !parent) { conflict(def, "The group it belongs under is missing."); continue; }
    if (parent && !parent.is_active) { conflict(def, `${parent.group_name} is switched off.`, parent); continue; }

    const wanted = system ? ownClassification(def)
      : { classification_mode: def.mode, ...classify(parent, { classification_mode: def.mode, account_nature: def.nature, reporting_section: def.section }) };
    const same = tree.rows.find((r) => r.group_name_key === nameKey(def.name));
    if (same) {
      // The company made this very group itself: use it, and leave it as it is.
      if (!system && same.parent_group_uuid === parent.group_uuid && CLASSIFICATION.every((f) => same[f] === wanted[f])) { found.set(def.code, same); report.existing.push(def.code); }
      else conflict(def, `The name ${same.group_name} is used by the group ${tree.path(same.group_uuid)}.`, same);
      continue;
    }

    const row = (await LedgerGroup.create({
      group_uuid: seededId(tree.companyUuid, def.code), company_uuid: tree.companyUuid, group_code: def.code, group_name: def.name,
      parent_group_uuid: parent?.group_uuid || null, ...wanted, is_system_defined: system, display_order: (index + 1) * 10, description: def.description || "",
      created_by: actor.userName, updated_by: actor.userName,
    })).toObject();
    tree = new Hierarchy(tree.companyUuid, [...tree.rows, row]);
    found.set(def.code, row);
    report.created.push(def.code);
  }
  if (report.created.length) {
    await LedgerGroupAudit.create({ company_uuid: tree.companyUuid, action: "seed", actor: actor.userName, actor_id: actor.id || "", after: { template: system ? "system" : "extended", created: report.created } });
  }
  return report;
}

/**
 * The 28 groups of a company. Call it when a company is made; calling it for an
 * older one fills in what is missing.
 */
async function initializeCompany(companyUuid, { actor = SYSTEM } = {}) {
  // autoIndex is off in production, and the rules against duplicates must hold from the first group on.
  await LedgerGroup.createIndexes();
  const tree = await loadHierarchy(companyUuid);
  if (SYSTEM_GROUPS.every((g) => tree.code(g.code)?.is_system_defined)) return { created: [], existing: SYSTEM_GROUPS.map((g) => g.code), conflicts: [] };
  const report = await withHierarchyLock(companyUuid, (now) => addMissing(now, SYSTEM_GROUPS, { system: true, actor }));
  if (report.conflicts.length) logger.warn({ conflicts: report.conflicts.map((c) => c.group_code) }, "Some ledger groups could not be added");
  return report;
}

/** The optional groups (GST, advances, expense heads). */
const enableExtendedTemplate = (companyUuid, { actor = SYSTEM } = {}) =>
  withHierarchyLock(companyUuid, (tree) => addMissing(tree, EXTENDED_GROUPS, { system: false, actor }));

/** At start: the company of this database gets its groups. Returns how many were added. */
async function prepareLedgerGroups() {
  return (await initializeCompany(await currentCompany())).created.length;
}

module.exports = { initializeCompany, enableExtendedTemplate, prepareLedgerGroups };
