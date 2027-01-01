import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { buildTemplate, readWorkbook, savingParts } from './excelUpload';

const bytes = (book) => XLSX.write(book, { type: 'array', bookType: 'xlsx' });
const fill = (rows) => {
  const book = buildTemplate();
  for (const [name, data] of Object.entries(rows)) XLSX.utils.sheet_add_aoa(book.Sheets[name], data, { origin: 'A2' });
  return bytes(book);
};

describe('the upload file', () => {
  it('says so when the sample is still empty, and never reads its examples as data', () => {
    expect(readWorkbook(bytes(buildTemplate())).problems).toEqual(['The sheets are empty.']);
  });

  it('reads the rows with their Excel row numbers, skipping blank ones', () => {
    const file = readWorkbook(fill({ Customers: [['Asha', 9800000001, 'Customer', '', '', 1500, 'Dr'], [], ['Ravi', '', 'Customer']] }));
    expect(file.problems).toEqual([]);
    expect(file.customers.map((r) => [r.row, r.name, r.mobile, r.balance])).toEqual([[2, 'Asha', 9800000001, 1500], [4, 'Ravi', '', '']]);
    expect(file.items).toEqual([]);
  });

  it('reads customers by ledger group, and older files by customer group', () => {
    const read = (label, value) => {
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Name', 'Mobile', label, 'Type', 'Email', 'Opening Balance', 'Dr or Cr'], ['Asha', '', value]]), 'Customers');
      return readWorkbook(bytes(book));
    };
    expect(read('Ledger Group', 'Sundry Debtors').customers[0]).toMatchObject({ ledger: 'Sundry Debtors', group: '' });
    expect(read('Customer Group', 'Customer').customers[0]).toMatchObject({ ledger: '', group: 'Customer' });
    expect(read('Group', 'x').problems[0]).toMatch('"Ledger Group"');
  });

  it('refuses another file and a changed first row', () => {
    const other = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(other, XLSX.utils.aoa_to_sheet([['a'], ['b']]), 'Sheet1');
    expect(readWorkbook(bytes(other)).problems[0]).toMatch('no Customers');
    const changed = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(changed, XLSX.utils.aoa_to_sheet([['Item', 'Item Group'], ['Mug', 'Gifts']]), 'Items');
    expect(readWorkbook(bytes(changed)).problems[0]).toMatch('"Item Name"');
  });

  it('saves only good rows, in small parts, keeping the prices of one item together', () => {
    const customers = Array.from({ length: 120 }, (_, i) => ({ row: i + 2, name: `C${i}` }));
    const prices = [{ row: 2, name: 'Card' }, { row: 3, name: 'Mug' }, { row: 4, name: ' card ' }];
    const parts = savingParts({ customers, items: [], prices }, {
      customers: customers.map((r) => ({ row: r.row, status: r.row === 2 ? 'error' : 'new' })),
      items: [], prices: [{ row: 2, status: 'new' }, { row: 3, status: 'skip' }],
    });
    expect(parts.map((p) => (p.customers || p.prices).length)).toEqual([50, 50, 19, 2]);
    expect(parts[3].prices.map((r) => r.row)).toEqual([2, 4]);
  });
});
