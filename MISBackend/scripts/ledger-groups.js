#!/usr/bin/env node
/**
 * Sets up the ledger groups of an existing database and matches its ledgers.
 *
 *   MONGO_URI=... node scripts/ledger-groups.js [--plan|--seed|--extended|--map] [--details]
 *
 *   --plan      (default) say what is missing and what would be matched; writes nothing
 *   --seed      add the missing ones of the 28 standard groups
 *   --extended  --seed, and the optional groups (GST, advances, expense heads)
 *   --map       --seed, and put each older ledger whose group is certain in it
 *   --details   also list the ledgers a person has to decide, with their names
 *
 * Every mode can be run again: it adds only what is missing and never changes a
 * group, or the group of a ledger that has one.
 */
require('dotenv').config();
const mongoose = require('mongoose');

const MODES = ['--plan', '--seed', '--extended', '--map'];

async function run({ mode = '--plan', details = false, log = console.log } = {}) {
  const { knownCompany, currentCompany } = require('../src/services/companyContextService');
  const { loadHierarchy } = require('../src/services/ledgerGroupHierarchy');
  const seeds = require('../src/services/ledgerGroupSeedService');
  const ledgers = require('../src/services/ledgerGroupLedgerService');
  const { SYSTEM_GROUPS } = require('../src/constants/ledgerGroups');

  const company = mode === '--plan' ? await knownCompany() : await currentCompany();
  const say = (title, report) => {
    log(`${title}: ${report.created.length} added, ${report.existing.length} there already, ${report.conflicts.length} not possible`);
    for (const c of report.conflicts) log(`  ${c.group_code} ${c.group_name}: ${c.reason}`);
  };
  if (mode !== '--plan') say('Standard groups', await seeds.initializeCompany(company));
  if (mode === '--extended') say('Optional groups', await seeds.enableExtendedTemplate(company));
  if (mode === '--map') log(`Ledgers matched: ${(await ledgers.applyMapping(company, { userName: 'ledger-groups script' })).mapped}`);

  const tree = await loadHierarchy(company);
  const missing = SYSTEM_GROUPS.filter((g) => !tree.code(g.code));
  log(`Groups: ${tree.rows.length}. Standard groups missing: ${missing.length}.`);
  if (!tree.rows.length) { log('Run --seed first; then the ledgers can be compared.'); return null; }
  const { summary, rows } = await ledgers.mappingPlan(company);
  log(`Ledgers without a group: ${rows.length}. Certain: ${summary.mapped}, several possible: ${summary.ambiguous}, type does not fit: ${summary.conflict}, unknown: ${summary.unmapped}.`);
  if (details) for (const r of rows) log(`  [${r.status}] ${r.ledger_name} (${r.ledger_id}) ${r.status === 'mapped' ? `-> ${r.suggestions[0].path}` : r.reason}`);
  return summary;
}

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.find((a) => !MODES.includes(a) && a !== '--details');
  const modes = args.filter((a) => MODES.includes(a));
  if (unknown || modes.length > 1) throw new Error(unknown ? `Unknown option ${unknown}.` : 'Choose one of the modes.');
  if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI.');
  // Nothing may be made in the database just by looking at it.
  await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false });
  try { await run({ mode: modes[0], details: args.includes('--details') }); } finally { await mongoose.disconnect(); }
}

if (require.main === module) main().catch((err) => { console.error(err.message); process.exitCode = 1; });
module.exports = { run };
