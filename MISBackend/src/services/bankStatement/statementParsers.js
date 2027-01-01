// Turns SBI statement files (CSV, PDF text, notepad text) into entries. No database access.
const { v4: uuid } = require('uuid');
const { parseAmount } = require('../../utils/money');
const { checkStatement } = require('./statementChecks');

// --------------- helpers ---------------

const toAmt = parseAmount;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// A calendar day at 00:00 UTC, or null for a day that does not exist (31 Feb).
function utcDay(year, month, day) {
  const y = Number(year) < 100 ? 2000 + Number(year) : Number(year);
  const date = new Date(Date.UTC(y, Number(month) - 1, Number(day)));
  return date.getUTCMonth() === Number(month) - 1 && date.getUTCDate() === Number(day) ? date : null;
}

// The day always comes first, as Indian banks write it: 05/03/2026, 5-3-26,
// 5 Mar 2026, 05-Mar-26, or 2026-03-05.
function parseDateStr(str) {
  const s = String(str || '').trim();
  const dmy = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})(?:\s+\d{1,2}:\d{2}.*)?$/);
  if (dmy) return utcDay(dmy[3], dmy[2], dmy[1]);
  const ymd = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[T\s].*)?$/);
  if (ymd) return utcDay(ymd[1], ymd[2], ymd[3]);
  const named = s.match(/^(\d{1,2})[\s-]+([A-Za-z]{3})[a-z]*[\s-]+(\d{4}|\d{2})$/);
  if (named) {
    const month = MONTHS.indexOf(named[2].toLowerCase()) + 1;
    return month ? utcDay(named[3], month, named[1]) : null;
  }
  return null;
}

// One line of a CSV or a pasted sheet. Cells in quotes may hold the separator: "1,234.50".
function splitCells(line, separator) {
  const cells = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell.trim()) { quoted = true; cell = ''; } else if (ch === separator) { cells.push(cell.trim()); cell = ''; } else cell += ch;
  }
  cells.push(cell.trim());
  return cells;
}

const LAST_AMOUNT = /(?:\d[\d,]*\.\d{2})/g;
const unreadLine = (line) => String(line || '').replace(/\s+/g, ' ').trim().slice(0, 200);
const openingBalanceIn = (text) => {
  const found = text.match(/(?:opening balance|brought forward|balance as on)[^\n]*?(\d[\d,]*\.\d{2})/i);
  return found ? toAmt(found[1]) : null;
};

// Normalise CSV header: trim, lowercase, collapse separators → underscore.
// A header with a trailing separator (e.g. "Ref No./Cheque No.") would
// otherwise collapse to "ref_no_cheque_no_" with a stray trailing
// underscore, silently breaking the row['ref_no_cheque_no'] lookup below
// for exactly the column name this parser documents as the expected format.
const normHeader = (h) => h.trim().toLowerCase().replace(/[\s\/\.\-]+/g, '_').replace(/[^a-z0-9_]/g, '').replace(/^_+|_+$/g, '');

// Parse SBI bank statement CSV
// Expected columns (in order): Txn Date, Value Date, Description, Ref No./Cheque No., Branch Code, Debit, Credit, Balance
function parseSbiCsv(text) {
  // Spreadsheet copy/paste uses tabs; accept it alongside comma-separated CSV.
  const isHeader = (line) => /txn|date/i.test(line) && /debit|withdrawal/i.test(line) && /credit|deposit/i.test(line);
  const separator = text.split('\n').some((line) => line.includes('\t') && isHeader(line)) ? '\t' : ',';
  // Only the line end is trimmed: an empty first cell must keep its place.
  const lines = text.split('\n').map((l) => l.replace(/[\r ]+$/, '')).filter((l) => l.trim());

  // Find the header row (contains "txn" or "date" and "debit" and "credit")
  let headerIdx = -1;
  let headers = [];
  for (let i = 0; i < Math.min(lines.length, 40); i++) {
    if (isHeader(lines[i]) && lines[i].includes(separator)) {
      headers = splitCells(lines[i], separator).map(normHeader);
      headerIdx = i;
      break;
    }
  }

  if (headerIdx === -1) {
    return { entries: [], error: 'Header row not found. Expected columns: Txn Date, Debit, Credit, Balance.' };
  }

  // Extract account name from lines before header (SBI puts it there)
  let accountName = '';
  for (let i = 0; i < headerIdx; i++) {
    const parts = splitCells(lines[i], separator);
    const lower = lines[i].toLowerCase();
    if (lower.includes('account name') || lower.includes('acc name')) {
      accountName = parts[1] || parts[0] || '';
      break;
    }
    if (lower.includes('sbi') || lower.includes('state bank') || parts[1]) {
      accountName = accountName || parts[1] || '';
    }
  }

  const column = (...patterns) => {
    for (const pattern of patterns) {
      const at = headers.findIndex((h) => pattern.test(h));
      if (at >= 0) return at;
    }
    return -1;
  };
  const at = {
    date: column(/^(txn|tran|transaction|post)_?date$/, /^date$/, /^(?!val).*date/),
    valueDate: column(/^val(ue)?_(date|dt)$/),
    description: column(/description|narration|particulars|details|remarks/),
    ref: column(/^ref|reference/, /cheque|chq/),
    debit: column(/debit|withdrawal/),
    credit: column(/credit|deposit/),
    balance: column(/balance/),
  };

  const entries = [];
  const unread = [];
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const vals = splitCells(lines[i], separator);
    const cell = (name) => (at[name] >= 0 ? vals[at[name]] || '' : '');
    const amount = (name) => Math.abs(toAmt(cell(name).replace(/\s*\(?(dr|cr)\.?\)?$/i, '')));
    const txnDate = parseDateStr(cell('date'));
    const debit = amount('debit');
    const credit = amount('credit');
    if (!txnDate || (!debit && !credit) || (debit && credit)) {
      // A line with a date or an amount is a transaction that could not be read.
      // Totals at the foot have no date; a row of zeros moves no money.
      const zero = (name) => !cell(name) || /^[-0.,\s]*$/.test(cell(name));
      if (/\d/.test(cell('date')) && !(zero('debit') && zero('credit'))) unread.push(unreadLine(lines[i]));
      continue;
    }

    entries.push({
      entry_uuid:   uuid(),
      txn_date:     txnDate,
      value_date:   parseDateStr(cell('valueDate')) || txnDate,
      description:  cell('description').replace(/\s+/g, ' ').trim(),
      ref_no:       cell('ref'),
      debit,
      credit,
      balance:      /dr\.?\)?$/i.test(cell('balance')) ? -amount('balance') : toAmt(cell('balance').replace(/\s*\(?cr\.?\)?$/i, '')),
      direction:    credit > 0 ? 'in' : 'out',
      match_status: 'unmatched',
    });
  }

  return { entries, error: null, accountName, unread, openingBalance: null };
}

// Money in or out, from the bank's own words. null when they do not say.
function directionOf(description) {
  const d = String(description || '').toUpperCase().trim();
  const out = /^(TO |BY DEBIT|DEBIT)/.test(d) || /\/UPI\/DR\/|UPI\/DR\//.test(d);
  const into = /^(BY |INB |CREDIT|NEFT CR|IMPS CR)/.test(d) || /UPI\/CR\//.test(d);
  if (out === into) return /^BY DEBIT/.test(d) ? 'out' : null;
  return out ? 'out' : 'in';
}

// A row that shows one amount and the balance. Which column the amount stood in is
// lost, so a row whose words do not tell waits for the balance check.
function oneAmount(amount, description) {
  const direction = directionOf(description);
  return { direction, debit: direction === 'in' ? 0 : amount, credit: direction === 'in' ? amount : 0 };
}

// Parse raw text extracted from SBI PDF bank statement.
// Handles both single-line-per-transaction and multi-line (one column per line) layouts.
function parseSbiPdfText(text) {
  let accountName = '';
  // Grab account name from header area
  const nameMatch = text.match(/(?:account\s*(?:name|holder)\s*[:\-]?\s*)([A-Z][A-Z\s]+)/i);
  if (nameMatch) accountName = nameMatch[1].trim();

  const entries = [];
  const unread = [];

  // ── Strategy 1: single-line rows (each txn on one line) ──────────────────
  // Matches lines that contain at least one DD/MM/YYYY date and at least 2 amounts
  const rawLines = text.split('\n').map((l) => l.trim()).filter(Boolean);

  for (const line of rawLines) {
    const dates = line.match(/\d{2}[\/\-]\d{2}[\/\-]\d{4}/g);
    if (!dates) continue;

    // Date must appear within the first 25 chars
    const firstDateIdx = line.indexOf(dates[0]);
    if (firstDateIdx > 25) continue;

    const txnDate   = parseDateStr(dates[0]);
    if (!txnDate) continue;
    const valueDate = dates[1] ? parseDateStr(dates[1]) : txnDate;

    // Strip dates, collect amounts
    let rest = line;
    for (const d of dates) rest = rest.replace(d, '');

    const allAmts = [];
    let m;
    const re = /([\d,]+\.\d{2})/g;
    while ((m = re.exec(rest)) !== null) allAmts.push(toAmt(m[1]));

    if (allAmts.length < 2) {
      if (allAmts.length) unread.push(unreadLine(line));
      continue;
    }

    const balance = allAmts[allAmts.length - 1];
    let debit = 0, credit = 0, single = false;
    if (allAmts.length >= 3) {
      debit  = allAmts[allAmts.length - 3];
      credit = allAmts[allAmts.length - 2];
    } else {
      debit = allAmts[0];
      single = true;
    }
    if (!debit && !credit) continue;

    const desc = rest.replace(/([\d,]+\.\d{2})/g, '').replace(/\s+/g, ' ').trim();

    entries.push({
      entry_uuid:   uuid(),
      txn_date:     txnDate,
      value_date:   valueDate || txnDate,
      description:  desc,
      ref_no:       '',
      debit,
      credit,
      balance,
      direction:    credit > 0 ? 'in' : 'out',
      match_status: 'unmatched',
      ...(single ? oneAmount(debit, desc) : {}),
    });
  }

  if (entries.length) return { entries, accountName, error: null, unread, openingBalance: openingBalanceIn(text) };

  // ── Strategy 2: multi-line / column-per-line layout ───────────────────────
  // Some PDFs have each column on its own line. Collect all dates in the text
  // and pair them with the surrounding numbers.
  const allDateMatches = [...text.matchAll(/\d{2}[\/\-]\d{2}[\/\-]\d{4}/g)];
  const allAmtMatches  = [...text.matchAll(/([\d,]+\.\d{2})/g)];

  for (let di = 0; di < allDateMatches.length; di++) {
    const txnDate = parseDateStr(allDateMatches[di][0]);
    if (!txnDate) continue;

    // Look for a second date (value date) close by in the text
    const dtPos = allDateMatches[di].index;
    let valueDate = txnDate;
    if (di + 1 < allDateMatches.length && allDateMatches[di + 1].index - dtPos < 30) {
      valueDate = parseDateStr(allDateMatches[di + 1][0]) || txnDate;
      di++; // skip value date
    }

    // Find the 3 amounts that come immediately after this date in the text
    const nearAmts = allAmtMatches
      .filter((a) => a.index > dtPos && a.index < dtPos + 300)
      .map((a) => toAmt(a[1]));

    if (nearAmts.length < 2) continue;

    const balance = nearAmts[nearAmts.length - 1];
    let debit = 0, credit = 0, single = false;
    if (nearAmts.length >= 3) {
      debit  = nearAmts[nearAmts.length - 3];
      credit = nearAmts[nearAmts.length - 2];
    } else {
      debit = nearAmts[0];
      single = true;
    }
    if (!debit && !credit) continue;

    // Grab the text between the date position and the first amount position
    const firstAmtPos = allAmtMatches.find((a) => a.index > dtPos)?.index || dtPos;
    const desc = text.substring(dtPos + 10, firstAmtPos).replace(/\s+/g, ' ').trim();

    entries.push({
      entry_uuid:   uuid(),
      txn_date:     txnDate,
      value_date:   valueDate,
      description:  desc,
      ref_no:       '',
      debit,
      credit,
      balance,
      direction:    credit > 0 ? 'in' : 'out',
      match_status: 'unmatched',
      ...(single ? oneAmount(debit, desc) : {}),
    });
  }

  const error = entries.length ? null : 'No transactions found in PDF. Make sure it is an SBI bank statement.';
  return { entries, accountName, error, unread, openingBalance: openingBalanceIn(text) };
}

// Parse SBI bank statement in fixed-width notepad/text format.
// Dates: "D Mon YYYY" or "DD Mon YYYY".  Direction: prefix "TO" = debit/out, "BY"/"INB" = credit/in.
function parseSbiTextFormat(text) {
  const DATE = '\\d{1,2}[\\s-]+[A-Za-z]{3}[a-z]*[\\s-]+(?:\\d{4}|\\d{2})';
  const startsWithDate = new RegExp(`^${DATE}\\b`);

  let accountName = '';
  const nameMatch = text.match(/account\s*(?:name|holder)?\s*[:\-]?\s*([A-Z][A-Z\s]{3,})/i);
  if (nameMatch) accountName = nameMatch[1].trim();

  // A long narration can wrap: the amounts are then on one of the next lines.
  const source = text.split('\n').map((line) => line.trim()).filter(Boolean);
  const lines = [];
  for (let i = 0; i < source.length; i += 1) {
    let line = source[i];
    if (startsWithDate.test(line)) {
      for (let more = 0; more < 6 && (line.match(LAST_AMOUNT) || []).length < 2
        && source[i + 1] && !startsWithDate.test(source[i + 1]); more += 1) {
        i += 1;
        line += `  ${source[i]}`;
      }
    }
    lines.push(line);
  }

  const entries = [];
  const unread = [];
  for (const lineStr of lines) {
    const dateParts = [...lineStr.matchAll(new RegExp(`\\b(${DATE})\\b`, 'g'))];
    if (!dateParts.length) continue;

    const txnDate = parseDateStr(dateParts[0][1]);
    const amounts = [...lineStr.matchAll(/(\d[\d,]*\.\d{2})(?!\d)/g)];
    if (!txnDate || amounts.length < 2) {
      if (startsWithDate.test(lineStr) && amounts.length) unread.push(unreadLine(lineStr));
      continue;
    }
    // Only a second date right beside the first is the value date. One further
    // along belongs to the narration.
    const firstEnd = dateParts[0].index + dateParts[0][0].length;
    const second = dateParts[1] && !lineStr.slice(firstEnd, dateParts[1].index).trim() ? dateParts[1] : null;
    const valueDate = (second && parseDateStr(second[1])) || txnDate;
    const datesEnd = second ? second.index + second[0].length : firstEnd;

    // A row holds the debit OR the credit, then the balance. Three amounts are a
    // debit, credit and balance only when one of the first two is zero; otherwise
    // the first amount is part of the narration.
    const lastAmount = amounts[amounts.length - 1];
    const overdrawn = /^\s*\(?dr\b/i.test(lineStr.slice(lastAmount.index + lastAmount[0].length)) || lineStr[lastAmount.index - 1] === '-';
    const balance = overdrawn ? -toAmt(lastAmount[1]) : toAmt(lastAmount[1]);
    const movement = toAmt(amounts[amounts.length - 2][1]);
    const third = amounts.length >= 3 ? toAmt(amounts[amounts.length - 3][1]) : null;
    const bothColumns = third !== null && (third === 0) !== (movement === 0);
    const firstAmount = amounts[amounts.length - (bothColumns ? 3 : 2)].index;
    const desc = lineStr.substring(datesEnd, firstAmount).replace(/\s+/g, ' ').trim()
      .replace(/\s+\d{6,}\s*$/, '').trim();
    const amount = bothColumns
      ? { debit: third, credit: movement, direction: movement > 0 ? 'in' : 'out' }
      : oneAmount(movement, desc);
    if (!amount.debit && !amount.credit) continue;
    const refMatch = desc.match(/(?:UPI\/(?:CR|DR)\/|NEFT\*[^*]+\*)([A-Z0-9]{8,})/i);

    entries.push({
      entry_uuid:   uuid(),
      txn_date:     txnDate,
      value_date:   valueDate,
      description:  desc,
      ref_no:       refMatch ? refMatch[1] : '',
      ...amount,
      balance,
      match_status: 'unmatched',
    });
  }

  const error = entries.length ? null : 'No transactions found in text format.';
  return { entries, accountName, error, unread, openingBalance: openingBalanceIn(text) };
}

// Reads a statement in any of the three forms and proves it with its balances.
// A paste can be a sheet, the notepad download, or text copied out of the PDF.
function readStatementText(text, parsers = [parseSbiCsv, parseSbiTextFormat, parseSbiPdfText]) {
  const clean = String(text || '').replace(/^\uFEFF/, '').replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n');
  let parsed = null;
  for (const parse of parsers) {
    const result = parse(clean);
    if (!result.error && result.entries.length) { parsed = result; break; }
    if (!parsed) parsed = result;
  }
  if (!parsed.entries.length) {
    return { entries: [], accountName: parsed.accountName || '', check: null,
      error: 'No transactions were found. Copy the whole statement, with the dates, amounts and balances, and paste it again.' };
  }
  const { rows, unknown, check } = checkStatement(parsed.entries, { openingBalance: parsed.openingBalance });
  check.unread = [
    ...(parsed.unread || []),
    ...unknown.map((row) => unreadLine(`${row.txn_date.toISOString().slice(0, 10)} ${row.description} ${row.debit || row.credit}`)),
  ];
  if (check.unread.length) check.status = 'problem';
  return { entries: rows, accountName: parsed.accountName || '', check, error: rows.length ? null : 'No row of this statement could be read for certain.' };
}

module.exports = {
  splitCells,
  readStatementText,
  parseSbiPdfText,
  parseSbiTextFormat,
  parseSbiCsv,
  toAmt,
  parseDateStr,
  normHeader,
};
