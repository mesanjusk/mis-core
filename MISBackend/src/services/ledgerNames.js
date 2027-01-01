// Entries may only be posted to a ledger that exists. Without this check a
// spelling mistake in an account box would open a new, empty ledger.
const Customer = require('../repositories/customer');
const Accounts = require('../repositories/accounts');
const { SYSTEM_ACCOUNTS } = require('./accountingPostingService');

const SYSTEM = new Set(Object.values(SYSTEM_ACCOUNTS || {}).map((name) => String(name).trim().toLowerCase()));
const clean = (value) => String(value || '').trim();
const exactly = (value) => new RegExp(`^${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

/** The names (or ids) in the list that no ledger has. */
async function missingLedgers(values) {
  const wanted = [...new Set(values.map(clean).filter(Boolean))];
  const missing = [];
  for (const value of wanted) {
    if (SYSTEM.has(value.toLowerCase())) continue;
    const found = await Customer.exists({ $or: [{ Customer_uuid: value }, { Customer_name: exactly(value) }] })
      || await Accounts.exists({ Is_archived: { $ne: true }, $or: [{ Account_uuid: value }, { Account_name: exactly(value) }] });
    if (!found) missing.push(value);
  }
  return missing;
}

const missingMessage = (names) => `There is no ledger called ${names.map((name) => `"${name}"`).join(', ')}. Choose one from the list, or create it first.`;

module.exports = { missingLedgers, missingMessage };
