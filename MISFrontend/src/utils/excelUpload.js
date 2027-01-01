import * as XLSX from 'xlsx';

// The sheets of the upload file. The server checks every value
// (excelUploadService.js); this only finds the columns and the rows.
export const SHEETS = {
  customers: {
    title: 'Customers',
    columns: [
      ['name', 'Name'], ['mobile', 'Mobile'], ['ledger', 'Ledger Group'], ['type', 'Type'], ['email', 'Email'],
      ['balance', 'Opening Balance'], ['side', 'Dr or Cr'],
    ],
    // Files made before ledger groups have this column in place of Ledger Group.
    extra: [['group', 'Customer Group']],
    either: ['Ledger Group', 'Customer Group'],
  },
  items: {
    title: 'Items',
    columns: [['name', 'Item Name'], ['group', 'Item Group'], ['unit', 'Unit'], ['type', 'Type'], ['description', 'Description']],
  },
  orders: {
    title: 'Orders',
    columns: [['type', 'Type'], ['number', 'No'], ['name', 'Customer Name'], ['mobile', 'Mobile'], ['details', 'Details']],
  },
  prices: {
    title: 'Prices',
    columns: [
      ['name', 'Item Name'], ['pricedBy', 'Priced By'], ['rate', 'Rate'], ['from', 'From Qty'], ['to', 'To Qty'],
      ['fixed', 'Fixed Price'], ['minSqft', 'Minimum Sq Ft'], ['gst', 'GST %'],
    ],
  },
};

const HELP = [
  ['How to fill this file'],
  ['Fill the Customers, Items, Orders and Prices sheets. Do not change the first row of a sheet. A sheet may stay empty.'],
  ['Names already in the MIS are skipped, so you can upload the same file again.'],
  [],
  ['Customers', 'Name', 'Mobile', 'Ledger Group', 'Type', 'Email', 'Opening Balance', 'Dr or Cr'],
  ['Example', 'Asha Traders', '9800000001', 'Sundry Debtors', 'Customer', '', 1500, 'Dr'],
  ['Example', 'City Paper House', '9800000002', 'Sundry Creditors', 'Vendor', '', 700, 'Cr'],
  ['Example', 'City Bank', '', 'Bank Accounts', '', '', 5000, 'Dr'],
  ['', 'Dr = they owe you, or your own cash and bank money. Cr = you owe them, or they paid in advance.'],
  ['', 'Ledger Group: Sundry Debtors for customers, Sundry Creditors for vendors, or any other balance sheet group of Ledger Groups.'],
  ['', 'Type: Customer, Vendor or Both. Empty means Customer, or Vendor under Sundry Creditors.'],
  [],
  ['Items', 'Item Name', 'Item Group', 'Unit', 'Type', 'Description'],
  ['Example', 'Visiting Card', 'Cards', 'Nos', 'Finished', ''],
  ['Example', 'Flex Banner', 'Banners', 'Sq Ft', 'Finished', ''],
  ['', 'Type: Finished, Service, Raw Material or Consumable. Empty means the usual type of the group.'],
  [],
  ['Orders', 'Type', 'No', 'Customer Name', 'Mobile', 'Details'],
  ['Example', 'Order', 1, 'Asha Traders', '9800000001', 'Visiting Card'],
  ['Example', 'Enquiry', 1, 'City School', '', 'ID Card'],
  ['', 'Type: Order or Enquiry. Empty No means the next number.'],
  ['', 'A customer who is not in the MIS yet is added. Two mobile numbers: put a comma between them.'],
  [],
  ['Prices', 'Item Name', 'Priced By', 'Rate', 'From Qty', 'To Qty', 'Fixed Price', 'Minimum Sq Ft', 'GST %'],
  ['Example', 'Mug', 'Piece', 150, '', '', '', '', 18],
  ['Example', 'Flex Banner', 'Sq Ft', 12, '', '', '', 4, 18],
  ['Example', 'Visiting Card', 'Quantity', 3, 100, 499, '', '', 18],
  ['Example', 'Visiting Card', 'Quantity', '', 500, '', 900, '', 18],
  ['', 'Priced By: Piece, Sq Ft or Quantity. For Quantity write one row for each quantity range.'],
  ['', 'Rate is for one piece or one square foot. Fixed Price is for the whole quantity, instead of a rate.'],
];

export function buildTemplate() {
  const book = XLSX.utils.book_new();
  for (const { title, columns } of Object.values(SHEETS)) {
    const sheet = XLSX.utils.aoa_to_sheet([columns.map(([, label]) => label)]);
    sheet['!cols'] = columns.map(([, label]) => ({ wch: Math.max(14, label.length + 4) }));
    XLSX.utils.book_append_sheet(book, sheet, title);
  }
  const help = XLSX.utils.aoa_to_sheet(HELP);
  help['!cols'] = [{ wch: 12 }, ...Array(8).fill({ wch: 18 })];
  XLSX.utils.book_append_sheet(book, help, 'How to fill');
  return book;
}

export const downloadTemplate = () => XLSX.writeFile(buildTemplate(), 'MIS_upload.xlsx');

const plain = (value) => String(value ?? '').toLowerCase().replace(/[^a-z0-9%]/g, '');

/** { customers, items, orders, prices, problems } from the bytes of an Excel file. */
export function readWorkbook(bytes) {
  const book = XLSX.read(bytes, { type: 'array' });
  const out = { problems: [] };
  let found = 0;
  for (const [key, { title, columns, extra = [], either = [] }] of Object.entries(SHEETS)) {
    out[key] = [];
    const sheetName = book.SheetNames.find((name) => plain(name) === plain(title));
    if (!sheetName) continue;
    found += 1;
    const sheet = book.Sheets[sheetName];
    const grid = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true, blankrows: true });
    const firstRow = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']).s.r + 1 : 1;
    const head = (grid[0] || []).map(plain);
    const rows = grid.slice(1).map((cells, i) => [i + firstRow + 1, cells]).filter(([, cells]) => cells.some((cell) => String(cell).trim()));
    if (!rows.length) continue;
    const has = (label) => head.includes(plain(label));
    const missing = columns.map(([, label]) => label).filter((label) => !has(label) && !(either.includes(label) && either.some(has)));
    if (missing.length) {
      out.problems.push(`${title} sheet: the first row has no "${missing.join('", "')}". Use the first row of the sample file.`);
      continue;
    }
    out[key] = rows.map(([row, cells]) => Object.fromEntries([
      ['row', row], ...[...columns, ...extra].map(([field, label]) => [field, cells[head.indexOf(plain(label))] ?? '']),
    ]));
  }
  if (!found) out.problems.push('This file has no Customers, Items, Orders or Prices sheet. Use the sample file.');
  else if (!out.problems.length && Object.keys(SHEETS).every((key) => !out[key].length)) out.problems.push('The sheets are empty.');
  return out;
}

const PART = 50;
// Each order also gets its jobs and its design file.
const ORDER_PART = 3;

/**
 * The rows that passed the check, in parts small enough for one request:
 * customers, then items, orders and prices. All price rows of an item stay together.
 */
export function savingParts(file, checked) {
  const good = (key) => new Set((checked[key] || []).filter((r) => r.status === 'new').map((r) => r.row));
  const parts = [];
  for (const [key, size] of [['customers', PART], ['items', PART], ['orders', ORDER_PART]]) {
    const wanted = good(key);
    const rows = (file[key] || []).filter((r) => wanted.has(r.row));
    for (let i = 0; i < rows.length; i += size) parts.push({ [key]: rows.slice(i, i + size) });
  }
  const nameOf = (row) => String(row.name).trim().replace(/\s+/g, ' ').toLowerCase();
  const wanted = good('prices');
  const names = [...new Set(file.prices.filter((r) => wanted.has(r.row)).map(nameOf))];
  for (let i = 0; i < names.length; i += PART) {
    const some = new Set(names.slice(i, i + PART));
    parts.push({ prices: file.prices.filter((r) => some.has(nameOf(r))) });
  }
  return parts;
}
