// The rows of one day book page: read from a photo or a CSV, then checked. A row
// that is not complete is reported, never dropped or filled in by a guess.
const { parseDateStr, splitCells } = require('./bankStatement/statementParsers');

const MODES = ['cash', 'cheque', 'upi', 'neft', 'bank'];
const paise = (value) => Math.round(Number(value || 0) * 100);
const officeToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

/** A written amount as a number: "1,250/-" is 1250. null when it is not one clear number. */
function amountOf(value) {
  const text = String(value ?? '').replace(/^\s*(?:₹|rs\.?|inr)\s*/i, '').replace(/\s*(?:\/-|\/=|-\/)\s*$/, '').replace(/,/g, '').trim();
  return /^\d+(?:\.\d{1,2})?$/.test(text) ? Number(text) : null;
}

/** Which bank a bank entry is of, 1 or 2. For a few days the bottom part was kept as the note "Part 3". */
const bankNoOf = (row) => (Number(row.bank_no) === 2 || (!row.bank_no && /^part 3$/i.test(row.notes || '')) ? 2 : 1);

const directionOf = (value) => {
  const text = String(value || '').trim().toLowerCase();
  return text === 'in' || text === 'out' ? text : '';
};

// A page without a year gets this year. On 2 January the page of 31 December is last year's.
function dayOfPage(value, today) {
  const date = parseDateStr(value);
  if (!date) return '';
  const day = date.toISOString().slice(0, 10);
  if (day <= today) return day;
  const lastYear = `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`;
  return day.slice(0, 4) === today.slice(0, 4) && Number(day.slice(5, 7)) - Number(today.slice(5, 7)) >= 6 ? lastYear : day;
}

/** What the photo reader said, as rows for the checking screen. */
function readPages(page, today) {
  const read = {
    date: dayOfPage(page.date, today),
    opening_balance: amountOf(page.opening_balance),
    closing_balance: amountOf(page.closing_balance),
    rows: (page.entries || []).filter((row) => row.party || row.amount).map((row) => {
      const amount = amountOf(row.amount);
      const direction = directionOf(row.direction);
      // The page has three parts: the cash, and below it one part for each bank.
      const part = Number(row.part) || 1;
      const book = part > 1 || row.book.toLowerCase() === 'bank' ? 'bank' : 'cash';
      const written = MODES.includes(row.mode.toLowerCase()) ? row.mode.toLowerCase() : 'cash';
      const mode = book === 'bank' && written === 'cash' ? 'bank' : written;
      return {
        time: row.time, party: row.party, amount: amount === null ? row.amount : String(amount), direction,
        book, ...(book === 'bank' ? { bank_no: part > 2 ? 2 : 1 } : {}), mode, notes: row.notes, checked: row.checked,
        unsure: Boolean(row.unsure || !amount || !direction || !row.party),
      };
    }),
  };
  // A pen mark read as a dot: "15.15" is 1515 when the entries add up to exactly that.
  const whole = amountOf(String(page.closing_balance ?? '').replace('.', ''));
  if (whole !== null && whole !== read.closing_balance) {
    const { known, difference } = cashCheck({ ...read, closing_balance: whole, entries: read.rows });
    if (known && read.opening_balance !== null && !difference) read.closing_balance = whole;
  }
  return read;
}

function rowsFromCsv(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim());
  const headers = splitCells(lines[0] || '', ',').map((h) => h.toLowerCase());
  const absent = ['date', 'party', 'amount', 'direction', 'book'].filter((name) => !headers.includes(name));
  if (absent.length) return { problems: [`The first line must name the columns. Missing: ${absent.join(', ')}.`] };
  const page = { date: '', opening_balance: null, closing_balance: null, rows: [], problems: [] };
  for (const [index, line] of lines.slice(1).entries()) {
    const cells = splitCells(line, ',');
    if (cells.length > headers.length && cells.slice(headers.length).some(Boolean)) {
      page.problems.push(`Line ${index + 2} has too many commas. Put an amount like "1,250" in quotes.`);
      continue;
    }
    const row = Object.fromEntries(headers.map((h, i) => [h, cells[i] || '']));
    if (row.date && !page.date) page.date = row.date;
    if (row.date && row.date !== page.date) page.problems.push(`Line ${index + 2} is of another date. Upload one day at a time.`);
    const slot = String(row.time || '').toUpperCase();
    if (slot === 'OB') page.opening_balance = row.amount;
    else if (slot === 'CB') page.closing_balance = row.amount;
    else page.rows.push({ ...row, checked: /^(yes|true)$/i.test(row.checked || '') });
  }
  return page;
}

/** Checks a whole page before it is saved. Returns the clean entries, or the problems. */
function checkRows(page, today) {
  const problems = [...(page.problems || [])];
  const date = parseDateStr(page.date);
  const day = date ? date.toISOString().slice(0, 10) : '';
  if (!problems.length || page.rows) {
    if (!day) problems.push('Enter the date of the page.');
    else if (day > today) problems.push('The date is after today.');
  }
  const balance = (value, name) => {
    if (value === null || value === undefined || value === '') return null;
    const amount = amountOf(value);
    if (amount === null) problems.push(`The ${name} balance is not a clear amount.`);
    return amount;
  };
  const opening = balance(page.opening_balance, 'opening');
  const closing = balance(page.closing_balance, 'closing');
  const entries = [];
  for (const [index, row] of (page.rows || []).entries()) {
    const party = String(row.party || '').replace(/\s+/g, ' ').trim();
    const written = String(row.amount ?? '').trim();
    if (!party && !written) continue;
    const amount = amountOf(written);
    const direction = directionOf(row.direction);
    const book = String(row.book || '').trim().toLowerCase();
    const wrong = [
      !party && 'the name', !amount && 'a clear amount', !direction && 'received or paid', !['cash', 'bank'].includes(book) && 'cash or bank',
    ].filter(Boolean);
    if (wrong.length) { problems.push(`Entry ${index + 1}${party ? ` (${party})` : ''} needs ${wrong.join(' and ')}.`); continue; }
    const mode = String(row.mode || '').trim().toLowerCase();
    entries.push({
      time_slot: String(row.time || ''), party, amount, direction, book, ...(book === 'bank' ? { bank_no: bankNoOf(row) } : {}),
      mode: book === 'cash' ? 'cash' : MODES.includes(mode) && mode !== 'cash' ? mode : 'bank',
      checked: row.checked === true, notes: String(row.notes || '').trim(),
    });
  }
  if (!entries.length && !problems.length) problems.push('There are no entries.');
  return { day, opening, closing, entries, problems };
}

/** Opening + cash received - cash paid must be the closing balance. Bank entries do not touch the cash. */
function cashCheck(diary) {
  const sum = (direction) => (diary.entries || [])
    .filter((entry) => entry.book === 'cash' && entry.direction === direction && entry.entry_status !== 'rejected')
    .reduce((total, entry) => total + paise(entry.amount), 0);
  const expected = paise(diary.opening_balance) + sum('in') - sum('out');
  // Older drafts kept 0 for a balance that nobody wrote down.
  const known = diary.opening_balance_known !== false && diary.closing_balance_known !== false
    && Boolean(diary.opening_balance || diary.closing_balance);
  return { known, expected_closing: expected / 100, difference: known ? (paise(diary.closing_balance) - expected) / 100 : 0 };
}

// Used when a page is added to a day: the same line is not taken twice. Two equal
// lines on the page count as two.
function leaveOutSame(rows, saved) {
  const key = (row) => [row.party.toLowerCase().replace(/\s+/g, ' ').trim(), paise(row.amount), row.direction, row.book, row.book === 'bank' ? bankNoOf(row) : ''].join('|');
  const held = new Map();
  for (const row of saved) held.set(key(row), (held.get(key(row)) || 0) + 1);
  const fresh = rows.filter((row) => {
    const count = held.get(key(row)) || 0;
    if (count) held.set(key(row), count - 1);
    return !count;
  });
  return { fresh, left_out: rows.length - fresh.length };
}

module.exports = { amountOf, bankNoOf, readPages, rowsFromCsv, checkRows, cashCheck, leaveOutSame, officeToday, dayOfPage };
