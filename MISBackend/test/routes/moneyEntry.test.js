// Day book photos and bank statements: read right, checked, and never posted half.
require('../helpers/mongoSetup');
jest.setTimeout(60000);
process.env.GEMINI_API_KEY = 'test';
const mockRead = jest.fn();
jest.mock('../../src/services/geminiGatewayService', () => ({ generateGemini: jest.fn(), generateGeminiJson: (...args) => mockRead(...args) }));
jest.mock('../../src/middleware/auth', () => ({ requireAuth: (req, _res, next) => { req.user = { userName: 'Tester' }; next(); } }));

const express = require('express');
const request = require('supertest');
const DiaryDraft = require('../../src/repositories/diaryDraft');
const BankStatement = require('../../src/repositories/bankStatement');
const Customer = require('../../src/repositories/customer');
const Accounts = require('../../src/repositories/accounts');
const Transaction = require('../../src/repositories/transaction');
const { readStatementText } = require('../../src/services/bankStatement/statementParsers');
const { payerOf } = require('../../src/services/bankStatement/accountMemory');
const { matchParty } = require('../../src/utils/partyNames');
const { diarySchema } = require('../../src/services/geminiOcrService');
const { dayOfPage, amountOf, bankNoOf, rowsFromCsv, checkRows } = require('../../src/services/diaryRows');

const app = express();
app.use(express.json());
app.use('/diary', require('../../src/routes/DiaryDraft'));
app.use('/bank', require('../../src/routes/BankStatement'));

const party = async (name, group = 'Customer') => (await Customer.create({ Customer_name: name, Customer_group: group })).Customer_uuid;
const row = (over) => ({ party: 'Asha Patil', amount: '500', direction: 'in', book: 'cash', mode: 'cash', ...over });
const save = (over = {}) => request(app).post('/diary/upload-csv').send({ uploaded_by: 'T', date: '2026-12-30', opening_balance: 100, closing_balance: 450, rows: [row(), row({ party: 'Tea', amount: '150', direction: 'out' })], ...over });

describe('reading a statement', () => {
  const sheet = (...rows) => ['Txn Date\tValue Date\tDescription\tRef No./Cheque No.\tDebit\tCredit\tBalance', ...rows].join('\n');

  test('a sheet with quoted amounts and short dates keeps every digit, day first', () => {
    const { entries, check } = readStatementText([
      'Date,Narration,Withdrawal Amt.,Deposit Amt.,Balance',
      '05/03/26,"SHOP, MAIN ROAD","1,250.50",,"10,000.00"',
      '06/03/26,ALPHA,,"2,000.00","12,000.00 CR"',
    ].join('\n'));
    expect(entries.map((e) => [e.txn_date.toISOString().slice(0, 10), e.debit, e.credit, e.description]))
      .toEqual([['2026-03-05', 1250.5, 0, 'SHOP, MAIN ROAD'], ['2026-03-06', 0, 2000, 'ALPHA']]);
    expect(check).toMatchObject({ status: 'ok', opening_balance: 11250.5, closing_balance: 12000, total_in: 2000, total_out: 1250.5 });
  });

  test('a missing row is found by the balance, in either order', () => {
    const rows = ['1 Jan 2027\t1 Jan 2027\tA\t\t\t500.00\t1,500.00', '2 Jan 2027\t2 Jan 2027\tB\t\t200.00\t\t1,300.00', '3 Jan 2027\t3 Jan 2027\tC\t\t100.00\t\t1,200.00'];
    expect(readStatementText(sheet(...rows)).check.status).toBe('ok');
    expect(readStatementText(sheet(...[...rows].reverse())).check).toMatchObject({ status: 'ok', opening_balance: 1000, closing_balance: 1200 });
    const { check } = readStatementText(sheet(rows[0], rows[2]));
    expect(check).toMatchObject({ status: 'problem', breaks: [{ description: 'C', difference: -200 }] });
  });

  test('the balance decides a row whose words do not say in or out', () => {
    const { entries, check } = readStatementText([
      'Balance as on 1 Jan 2027 : 1,000.00',
      '1 Jan 2027  1 Jan 2027  CASH DEPOSIT MACHINE   500.00   1,500.00',
      '2 Jan 2027  2 Jan 2027  CHEQUE 123456   200.00   1,300.00',
      '2 Jan 2027  2 Jan 2027  TO TRANSFER-UPI/DR/629369895020/ASHA PAT/SBIN/asha1234',
      '/Paid   TRANSFER TO 4897691162095   300.00   1,000.00',
    ].join('\n'));
    expect(entries.map((e) => [e.direction, e.credit, e.debit])).toEqual([['in', 500, 0], ['out', 0, 200], ['out', 0, 300]]);
    expect(check).toMatchObject({ status: 'ok', unread: [], rows: 3 });
  });

  test('a line that cannot be read for certain is reported, not dropped', () => {
    const { entries, check } = readStatementText('1 Jan 2027  1 Jan 2027  SOMETHING   500.00   1,500.00\n2 Jan 2027  2 Jan 2027  BY TRANSFER-UPI/CR/823479363509/ASHA   200.00   1,700.00');
    expect(entries).toHaveLength(1);
    expect(check.status).toBe('problem');
    expect(check.unread).toHaveLength(1);
    expect(readStatementText(sheet('31/02/2027\t\tBAD DAY\t\t5.00\t\t10.00', '01/03/2027\t\tOK\t\t5.00\t\t5.00')).check.unread).toHaveLength(1);
  });
});

describe('saving a statement', () => {
  const text = (...rows) => ['Txn Date\tDescription\tRef No.\tDebit\tCredit\tBalance', ...rows].join('\n');
  const A = '01/01/2027\tBY TRANSFER-UPI/CR/111111111111/ASHA PAT/SBIN/asha.p@ok\t\t\t500.00\t1,500.00';
  const B = '02/01/2027\tTO TRANSFER-UPI/DR/222222222222/PH TRADE/HDFC/paper@ok\t\t200.00\t\t1,300.00';
  const C = '03/01/2027\tBY TRANSFER-UPI/CR/333333333333/ASHA PAT/SBIN/asha.p@ok\t\t\t700.00\t2,000.00';
  const D = '04/01/2027\tTO TRANSFER-UPI/DR/444444444444/PH TRADE/HDFC/paper@ok\t\t50.00\t\t1,950.00';
  const upload = (csv_text, over) => request(app).post('/bank/upload-csv').send({ csv_text, uploaded_by: 'T', ...over });

  test('a statement that does not add up is saved only on the person\'s word', async () => {
    const no = await upload(text(A, C));
    expect(no.status).toBe(422);
    expect(no.body).toMatchObject({ code: 'STATEMENT_CHECK', check: { breaks: [{ difference: -200 }] } });
    expect(await BankStatement.countDocuments()).toBe(0);
    expect((await upload(text(A, C), { accept_problems: true })).status).toBe(201);
  });

  test('days pasted again are left out, and a payer posted once is suggested next time', async () => {
    await party('Main Bank', 'Bank and Account');
    await party('Asha Patil'); await party('Paper House Nagpur');
    const first = (await upload(text(A, B))).body;
    expect(first.result.entries.map((e) => [e.account_assigned, e.auto_suggested])).toEqual([['Asha Patil', true], ['', false]]);
    const at = `/bank/${first.result.statement_uuid}/entry/${first.result.entries[1].entry_uuid}`;
    expect((await request(app).put(at).send({ account_assigned: 'Paper Hose' })).status).toBe(400);
    expect(await Accounts.countDocuments({ Account_name: 'Paper Hose' })).toBe(0);
    await request(app).put(at).send({ account_assigned: 'Paper House Nagpur' }).expect(200);
    await request(app).post(`${at}/confirm`).send({}).expect(200);

    const again = await upload(text(A, B));
    expect(again.body).toMatchObject({ nothing_new: true, result: { statement_uuid: first.result.statement_uuid } });
    const next = (await upload(text(A, B, C, D))).body;
    expect(next.summary).toMatchObject({ total: 2, known: 2, suggested: 2 });
    expect(next.result.entries.map((e) => [e.account_assigned, e.suggestion_source]))
      .toEqual([['Asha Patil', 'Name is close to the ledger'], ['Paper House Nagpur', 'Used 1 time before']]);
    expect(await Transaction.countDocuments()).toBe(1);
  });

  test('with two banks the bank must be chosen before posting', async () => {
    await party('Main Bank', 'Bank and Account'); await party('Second Bank', 'Bank and Account'); await party('Asha Patil');
    const { result } = (await upload(text(A, B))).body;
    const post = () => request(app).post(`/bank/${result.statement_uuid}/entry/${result.entries[0].entry_uuid}/confirm`).send({});
    expect((await post()).body.code).toBe('CHOOSE_BANK');
    const bank = await Customer.findOne({ Customer_name: 'Second Bank' });
    await request(app).put(`/bank/${result.statement_uuid}/ledger-account`).send({ ledger_account_uuid: bank.Customer_uuid });
    await post().expect(200);
    const txn = await Transaction.findOne().lean();
    expect(txn.Journal_entry.find((l) => l.Type === 'Debit').Account_id).toBe(bank.Customer_uuid);
  });
});

describe('the day book', () => {
  test('the photo comes back as rows; what is unclear is marked, and nothing is saved', async () => {
    mockRead.mockResolvedValue({ value: diarySchema.parse({ date: '2026-12-30', opening_balance: '1,000/-', closing_balance: null, entries: [
      { party: 'Asha, Main Road', amount: '12,500', direction: 'in', book: 'bank', mode: 'UPI' },
      { party: 'Tea', amount: '15?', direction: 'out', book: 'cash', checked: true },
    ] }) });
    const res = await request(app).post('/diary/upload-image').attach('file', Buffer.from('a'), { filename: '1.jpg', contentType: 'image/jpeg' })
      .attach('file', Buffer.from('b'), { filename: '2.jpg', contentType: 'image/jpeg' });
    expect(mockRead.mock.calls[0][0].parts).toHaveLength(2);
    expect(res.body.result).toMatchObject({ date: '2026-12-30', opening_balance: 1000, closing_balance: null, rows: [
      { party: 'Asha, Main Road', amount: '12500', book: 'bank', mode: 'upi', unsure: false }, { amount: '15?', unsure: true }] });
    expect(await DiaryDraft.countDocuments()).toBe(0);
  });

  test('a row that is not complete stops the save and is named', async () => {
    const res = await save({ rows: [row(), row({ party: 'Tea', amount: '15?', direction: '' })] });
    expect(res.status).toBe(400);
    expect(res.body.problems).toEqual(['Entry 2 (Tea) needs a clear amount and received or paid.']);
    expect((await save({ date: '2090-01-01' })).body.problems).toEqual(['The date is after today.']);
    expect(await DiaryDraft.countDocuments()).toBe(0);
  });

  test('a saved day is never replaced without asking; a second page is added without doubles', async () => {
    await party('Asha Patil');
    const first = await save();
    expect(first.body.check).toMatchObject({ difference: 0 });
    expect(first.body.result.entries[0]).toMatchObject({ account_assigned: 'Asha Patil', auto_suggested: true });
    expect((await save()).body).toMatchObject({ code: 'DAY_EXISTS', result: { entries: 2 } });
    const added = await save({ existing: 'add', opening_balance: null, closing_balance: 750, rows: [row(), row({ amount: '300' })] });
    expect(added.body).toMatchObject({ left_out: 1, check: { difference: 0 }, result: { opening_balance: 100, closing_balance: 750 } });
    expect(added.body.result.entries).toHaveLength(3);
    expect((await request(app).get('/diary/day?date=2026-12-31')).body.result).toMatchObject({ existing: null, previous: { closing_balance: 750 } });
  });

  test('confirm posts all or nothing: every entry needs a ledger, and the cash must agree', async () => {
    await party('Asha Patil'); await party('Office Cash', 'Bank and Account'); await party('Cash', 'Bank and Account');
    const draft = (await save({ closing_balance: 440 })).body.result;
    const confirm = (body = {}) => request(app).post(`/diary/${draft.diary_uuid}/confirm`).send(body);
    expect((await confirm()).body.code).toBe('NO_ACCOUNT');
    const tea = `/diary/${draft.diary_uuid}/entry/${draft.entries[1].entry_uuid}`;
    expect((await request(app).put(tea).send({ account_assigned: 'Tea Expence' })).status).toBe(400);
    await party('Tea Expense');
    await request(app).put(tea).send({ account_assigned: 'Tea Expense' }).expect(200);
    expect((await confirm()).body).toMatchObject({ code: 'CASH_DIFFERENCE', check: { expected_closing: 450, difference: -10 } });
    expect(await Transaction.countDocuments()).toBe(0);
    const done = await confirm({ accept_difference: true });
    expect(done.status).toBe(200);
    expect(done.body.result).toMatchObject({ status: 'confirmed', accepted_difference: -10 });
    const cash = await Customer.findOne({ Customer_name: 'Cash' });
    const posted = await Transaction.find().lean();
    expect(posted).toHaveLength(2);
    expect(posted.every((t) => t.Journal_entry.some((l) => l.Account_id === cash.Customer_uuid))).toBe(true);
  });

  test('bank entries ask which bank when there are two', async () => {
    await party('Asha Patil'); await party('Main Bank', 'Bank and Account');
    const second = await party('Second Bank', 'Bank and Account');
    const draft = (await save({ closing_balance: 100, rows: [row({ book: 'bank', mode: 'upi' })] })).body.result;
    const confirm = (body) => request(app).post(`/diary/${draft.diary_uuid}/confirm`).send(body);
    expect((await confirm({})).body.code).toBe('CHOOSE_BANK');
    expect((await confirm({ bank_account_uuid: 'x' })).status).toBe(400);
    await confirm({ bank_account_uuid: second }).expect(200);
    expect((await Transaction.findOne().lean()).Journal_entry.some((l) => l.Account_id === second)).toBe(true);
  });
});

describe('a page with two banks', () => {
  const entries = [row({ party: 'Asha Patil', amount: '600', bank_no: 1, book: 'bank', mode: 'bank' }), row({ party: 'Asha Patil', amount: '600', bank_no: 2, book: 'bank', mode: 'bank' })];

  test('each part of the page is read as its own bank', async () => {
    const line = (party, part, book = 'bank') => ({ party, amount: '600', direction: 'in', book, part, mode: book });
    mockRead.mockResolvedValue({ value: diarySchema.parse({ date: '2026-12-30', opening_balance: '100', closing_balance: '700', entries: [line('HMV', '1', 'cash'), line('Pritam', '2'), line('Rahul', 3, 'cash')] }) });
    const { body } = await request(app).post('/diary/upload-image').attach('file', Buffer.from('a'), { filename: '1.jpg', contentType: 'image/jpeg' });
    expect(body.result.rows.map((r) => [r.party, r.book, r.bank_no, r.mode])).toEqual([['HMV', 'cash', undefined, 'cash'], ['Pritam', 'bank', 1, 'bank'], ['Rahul', 'bank', 2, 'bank']]);
  });

  test('each bank is posted to its own account, and both are remembered', async () => {
    await party('Asha Patil');
    const first = await party('Main Bank', 'Bank and Account');
    let { result: draft } = (await save({ closing_balance: 100, rows: entries })).body;
    const confirm = (body) => request(app).post(`/diary/${draft.diary_uuid}/confirm`).send(body);
    expect((await confirm({ banks: { 1: first } })).body.code).toBe('ONE_BANK');
    const second = await party('Second Bank', 'Bank and Account');
    expect((await confirm({ banks: { 1: first } })).body.code).toBe('CHOOSE_BANK');
    expect((await confirm({ bank_account_uuid: first })).body.code).toBe('CHOOSE_BANK'); // a page opened before this change
    expect((await confirm({ banks: { 1: first, 2: first } })).body.code).toBe('SAME_BANK');
    expect(await Transaction.countDocuments()).toBe(0);
    await confirm({ banks: { 1: first, 2: second } }).expect(200);
    const debits = (await Transaction.find().lean()).map((t) => t.Journal_entry.find((l) => l.Type === 'Debit').Account_id);
    expect(debits.sort()).toEqual([first, second].sort());
    expect((await request(app).get('/diary/banks')).body.result).toEqual({ 1: { uuid: first, name: 'Main Bank' }, 2: { uuid: second, name: 'Second Bank' } });
  });

  test('a line can be moved to the other bank, and the same page again adds nothing', async () => {
    const { result } = (await save({ closing_balance: 100, rows: entries })).body;
    expect((await save({ closing_balance: 100, rows: entries, existing: 'add' })).body).toMatchObject({ left_out: 2 });
    const moved = await request(app).put(`/diary/${result.diary_uuid}/entry/${result.entries[0].entry_uuid}`).send({ bank_no: 2 });
    expect(moved.body.result.entries.map((e) => e.bank_no)).toEqual([2, 2]);
  });

  test('pages saved before, with the part in the note, keep their bank', () => {
    expect([{ notes: 'Part 2' }, { notes: 'Part 3' }, { notes: 'Part 3', bank_no: 1 }, {}].map(bankNoOf)).toEqual([1, 2, 1, 1]);
  });
});

test('amounts, page dates and CSV lines', () => {
  expect(['1,250/-', '₹ 40', 'Rs. 12.50', '15?', '12-50', ''].map(amountOf)).toEqual([1250, 40, 12.5, null, null, null]);
  expect(dayOfPage('31/12/2027', '2027-01-01')).toBe('2026-12-31');
  expect(dayOfPage('1/2/27', '2027-02-03')).toBe('2027-02-01');
  const csv = (line) => checkRows(rowsFromCsv(`date,time,party,amount,direction,book\n${line}`), '2027-01-01');
  expect(csv('2027-01-01,8,"Asha, Main","1,250",in,cash').entries[0]).toMatchObject({ party: 'Asha, Main', amount: 1250 });
  expect(csv('2027-01-01,8,Asha,1,250,in,cash').problems[0]).toMatch(/too many commas/);
});

test('a name is offered only when one ledger fits', () => {
  const names = ['Ramesh Kumar', 'Suresh Kumar', 'Asha Patil', 'Asha Patel Nagpur', 'Ravi', 'Ravi.'];
  expect(matchParty('Mr. RAMESH KUMAR', names)).toEqual({ name: 'Ramesh Kumar', exact: true });
  expect(matchParty('Ramesh Kumr', names)).toEqual({ name: 'Ramesh Kumar', exact: false });
  expect(matchParty('ramesh ku', names)).toEqual({ name: 'Ramesh Kumar', exact: false });
  expect(matchParty('Ravi', names)).toBeNull();
  expect(matchParty('Asha', names)).toBeNull();
  expect(payerOf('TRANSFER FROM 4897734162099')).toBeNull();
  expect(payerOf('BY TRANSFER-NEFT*SBIN0001*N123*ALPHA TRADERS').name).toBe('alpha traders');
});
