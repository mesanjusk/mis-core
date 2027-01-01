// Proves a statement was read right: each balance must be the one before it, plus
// money in, minus money out. Where the words of a row do not tell whether it is
// money in or out, the balance decides, because it is the bank's own arithmetic.

const paise = (value) => Math.round(Number(value || 0) * 100);
const movement = (row) => paise(row.credit > 0 ? row.credit : row.debit);
const signed = (row) => (row.direction === 'in' ? 1 : row.direction === 'out' ? -1 : 0) * movement(row);
const rupees = (value) => value / 100;

// Statements run from the oldest day down, or from the newest day down.
function newestFirst(rows) {
  const span = new Date(rows[0].txn_date) - new Date(rows[rows.length - 1].txn_date);
  if (span) return span > 0;
  // All of one day: the order that the balances follow.
  let down = 0;
  let up = 0;
  for (let i = 1; i < rows.length; i += 1) {
    if (Math.abs(paise(rows[i].balance) - paise(rows[i - 1].balance)) === movement(rows[i])) down += 1;
    if (Math.abs(paise(rows[i - 1].balance) - paise(rows[i].balance)) === movement(rows[i - 1])) up += 1;
  }
  return up > down;
}

/**
 * rows: the entries in the order of the statement; a row that could not be told
 * apart has direction null. Returns the rows in the same order, without those that
 * stay unknown (listed in `unknown`), and the check itself.
 */
function checkStatement(rows, { openingBalance = null } = {}) {
  const hasBalance = rows.length > 0 && rows.some((row) => paise(row.balance) !== 0);
  const reverse = hasBalance && newestFirst(rows);
  const ordered = reverse ? [...rows].reverse() : [...rows];

  if (hasBalance) {
    let before = openingBalance === null ? null : paise(openingBalance);
    for (const row of ordered) {
      const change = before === null ? null : paise(row.balance) - before;
      if (!row.direction && change && Math.abs(change) === movement(row)) {
        const amount = rupees(movement(row));
        row.direction = change > 0 ? 'in' : 'out';
        row.credit = change > 0 ? amount : 0;
        row.debit = change > 0 ? 0 : amount;
      }
      if (change && change === signed(row)) row.balance_checked = true;
      before = paise(row.balance);
    }
  }

  const unknown = ordered.filter((row) => !row.direction);
  const known = ordered.filter((row) => row.direction);
  const breaks = [];
  if (hasBalance) {
    for (let i = 1; i < ordered.length; i += 1) {
      if (!ordered[i].direction) continue;
      const expected = paise(ordered[i - 1].balance) + signed(ordered[i]);
      const difference = paise(ordered[i].balance) - expected;
      if (difference) {
        breaks.push({
          after_date: ordered[i - 1].txn_date,
          date: ordered[i].txn_date,
          description: ordered[i].description,
          amount: rupees(movement(ordered[i])),
          difference: rupees(difference),
        });
      }
    }
  }
  const first = known[0];
  const last = known[known.length - 1];
  const sum = (direction) => rupees(known.filter((row) => row.direction === direction).reduce((total, row) => total + movement(row), 0));
  return {
    rows: reverse ? known.reverse() : known,
    unknown,
    check: {
      // ok: the balances prove it; problem: they do not agree; none: no balances to compare
      status: breaks.length ? 'problem' : hasBalance && known.length > 1 ? 'ok' : 'none',
      breaks,
      rows: known.length,
      total_in: sum('in'),
      total_out: sum('out'),
      opening_balance: hasBalance && first ? rupees(paise(first.balance) - signed(first)) : null,
      closing_balance: hasBalance && last ? last.balance : null,
      from: first?.txn_date || null,
      to: last?.txn_date || null,
    },
  };
}

module.exports = { checkStatement };
