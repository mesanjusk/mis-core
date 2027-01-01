// Remembers which ledger the office chose for a payer, and offers it the next time
// the same payer is in a statement. It only fills in the account box, marked as a
// suggestion: a person still posts the row. Nothing here leaves the server.
const BankStatement = require('../../repositories/bankStatement');
const Customer = require('../../repositories/customer');
const { matchParty, nameWords } = require('../../utils/partyNames');
const { customerPurpose } = require('../../utils/listMeanings');

// Words of the bank itself. A narration of only these names nobody.
const BANK_WORDS = new Set(('to by from of transfer transferred upi neft rtgs imps inb dr cr debit credit payment paid received '
  + 'collect pay ref no txn bank branch account acc ac a c bulk posting deposit cash cheque chq clearing withdrawal '
  + 'mob mobile online net banking null na').split(' '));

/** Who a narration is about: a name to match, and a key that stays the same next time. */
function payerOf(description) {
  const text = String(description || '').replace(/\s+/g, ' ').trim();
  const upi = text.match(/UPI\/(?:CR|DR)\/\w+\/([^/]*)(?:\/([^/]*))?(?:\/([^/\s]*))?/i);
  if (upi) {
    const name = upi[1].trim();
    // The address after the bank's code tells two people of one name apart. SBI cuts
    // both at a fixed length, the same way each time.
    const address = String(upi[3] || '').toLowerCase().replace(/[^a-z0-9.@]/g, '');
    const key = nameWords(name).join(' ');
    return key ? { name, key: `upi|${key}|${address}` } : null;
  }
  const neft = text.match(/(?:NEFT|RTGS)\*[^*]+\*[^*]+\*([^*]+)/i);
  const name = (neft ? neft[1] : text).replace(/\S*\d\S*/g, ' ').replace(/[^\p{L}\p{M}& ]+/gu, ' ');
  const kept = nameWords(name).filter((word) => !BANK_WORDS.has(word));
  if (!kept.some((word) => word.length >= 3)) return null;
  return { name: kept.join(' '), key: `text|${kept.join(' ')}` };
}

/** Fills account_assigned on rows that have none. Returns how many were filled. */
async function suggestAccountsFromPast(entries) {
  const open = entries.filter((entry) => !entry.account_assigned && !entry.transaction_uuid);
  if (!open.length) return 0;

  const [past, customers] = await Promise.all([
    BankStatement.aggregate([
      { $match: { 'entries.entry_status': 'confirmed' } },
      { $unwind: '$entries' },
      { $match: { 'entries.entry_status': 'confirmed', 'entries.account_assigned': { $nin: ['', null] } } },
      { $sort: { 'entries.txn_date': -1 } },
      { $limit: 20000 },
      { $project: { _id: 0, description: '$entries.description', direction: '$entries.direction', account: '$entries.account_assigned' } },
    ]),
    Customer.find({ Customer_name: { $nin: ['', null] } }, { Customer_name: 1, Customer_group: 1 }).lean(),
  ]);

  const memory = new Map();
  for (const row of past) {
    const payer = payerOf(row.description);
    if (!payer) continue;
    const key = `${row.direction}|${payer.key}`;
    const accounts = memory.get(key) || new Map();
    accounts.set(row.account, (accounts.get(row.account) || 0) + 1);
    memory.set(key, accounts);
  }
  const names = customers.filter((c) => customerPurpose(c.Customer_group) !== 'bank' && !/cash/i.test(c.Customer_name))
    .map((c) => c.Customer_name);

  let filled = 0;
  for (const entry of open) {
    const payer = payerOf(entry.description);
    if (!payer) continue;
    const accounts = memory.get(`${entry.direction}|${payer.key}`);
    let account = '';
    let source = '';
    if (accounts) {
      // A payer posted to different ledgers before has to be chosen each time.
      if (accounts.size !== 1) continue;
      const [[name, count]] = accounts;
      account = name;
      source = `Used ${count} ${count === 1 ? 'time' : 'times'} before`;
    } else {
      const match = matchParty(payer.name, names);
      if (!match) continue;
      account = match.name;
      source = match.exact ? 'Same name as the ledger' : 'Name is close to the ledger';
    }
    entry.account_assigned = account;
    entry.auto_suggested = true;
    entry.suggestion_source = source;
    filled += 1;
  }
  return filled;
}

module.exports = { payerOf, suggestAccountsFromPast };
