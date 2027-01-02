// The rows of a day book page on the checking screen, before they are saved.
// The server checks the same things again (MISBackend/src/services/diaryRows.js).
const paise = (value) => Math.round(Number(value || 0) * 100);

let next = 0;
export const newRow = (over = {}) => {
  next += 1;
  return { id: `row-${next}`, party: '', amount: '', direction: '', book: 'cash', mode: 'cash', notes: '', time: '', checked: false, unsure: false, ...over };
};

/** "1,250/-" is 1250. null when it is not one clear number. */
export function amountOf(value) {
  const text = String(value ?? '').replace(/^\s*(?:₹|rs\.?|inr)\s*/i, '').replace(/\s*(?:\/-|\/=)\s*$/, '').replace(/,/g, '').trim();
  return /^\d+(?:\.\d{1,2})?$/.test(text) ? Number(text) : null;
}

/** Which bank a bank line is of: 1 is the middle part of the page, 2 the bottom part. As on the server. */
export const bankNoOf = (row) => (Number(row.bank_no) === 2 || (!row.bank_no && /^part 3$/i.test(row.notes || '')) ? 2 : 1);

export const isEmpty = (row) => !String(row.party).trim() && !String(row.amount).trim();
export const isComplete = (row) => Boolean(String(row.party).trim() && amountOf(row.amount) && row.direction);

/** Opening + cash received - cash paid = closing. */
export function pageCheck({ rows, opening, closing }) {
  const filled = rows.filter((row) => !isEmpty(row));
  const sum = (book, direction) => filled.filter((row) => row.book === book && row.direction === direction)
    .reduce((total, row) => total + paise(amountOf(row.amount)), 0);
  const openingAmount = amountOf(opening);
  const closingAmount = amountOf(closing);
  const cashIn = sum('cash', 'in');
  const cashOut = sum('cash', 'out');
  const known = openingAmount !== null && closingAmount !== null;
  const expected = paise(openingAmount) + cashIn - cashOut;
  return {
    count: filled.length,
    incomplete: filled.filter((row) => !isComplete(row)).length,
    unsure: filled.filter((row) => row.unsure && isComplete(row)).length,
    cashIn: cashIn / 100, cashOut: cashOut / 100, bankIn: sum('bank', 'in') / 100, bankOut: sum('bank', 'out') / 100,
    known, expected: openingAmount === null ? null : expected / 100,
    difference: known ? (paise(closingAmount) - expected) / 100 : 0,
  };
}

/**
 * Rows that alone could explain the difference: one on the wrong side moves the
 * closing by twice its amount, and one that should not be there by its amount.
 */
export function likelyRows(rows, difference) {
  const gap = paise(difference);
  if (!gap) return [];
  return rows.filter((row) => row.book === 'cash' && isComplete(row)).filter((row) => {
    const moved = (row.direction === 'in' ? 1 : -1) * paise(amountOf(row.amount));
    return -2 * moved === gap || -moved === gap;
  });
}

function splitCells(line) {
  const cells = [];
  let cell = '';
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) { cells.push(cell.trim()); cell = ''; } else cell += ch;
  }
  cells.push(cell.trim());
  return cells;
}

export function pageFromCsv(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim());
  const headers = splitCells(lines[0] || '').map((h) => h.toLowerCase());
  const missing = ['date', 'party', 'amount', 'direction', 'book'].filter((name) => !headers.includes(name));
  if (missing.length) return { error: `The first line must name the columns. Missing: ${missing.join(', ')}.` };
  const page = { date: '', opening_balance: null, closing_balance: null, rows: [], error: '' };
  for (const [index, line] of lines.slice(1).entries()) {
    const cells = splitCells(line);
    if (cells.slice(headers.length).some(Boolean)) return { error: `Line ${index + 2} has too many commas. Put an amount like "1,250" in quotes.` };
    const row = Object.fromEntries(headers.map((h, i) => [h, cells[i] || '']));
    if (row.date && page.date && row.date !== page.date) return { error: `Line ${index + 2} is of another date. Upload one day at a time.` };
    page.date = page.date || row.date;
    const slot = (row.time || '').toUpperCase();
    if (slot === 'OB') page.opening_balance = row.amount;
    else if (slot === 'CB') page.closing_balance = row.amount;
    else {
      const direction = row.direction.toLowerCase();
      page.rows.push({
        ...row, direction: ['in', 'out'].includes(direction) ? direction : '', book: row.book.toLowerCase() === 'bank' ? 'bank' : 'cash',
        mode: (row.mode || '').toLowerCase(), checked: /^(yes|true)$/i.test(row.checked || ''),
      });
    }
  }
  return page;
}

/** A phone photo is far larger than the reader needs. Smaller goes faster and fails less. */
export async function smallerPhoto(file, longest = 2400) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1_500_000 || typeof createImageBitmap !== 'function') return file;
  try {
    const picture = await createImageBitmap(file);
    const scale = Math.min(1, longest / Math.max(picture.width, picture.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(picture.width * scale);
    canvas.height = Math.round(picture.height * scale);
    canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', 0.9); });
    return blob && blob.size < file.size ? new File([blob], 'page.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}
