require('../helpers/mongoSetup');

let mockGroup = 'Admin User';
jest.mock('../../src/middleware/auth', () => ({
  requireAuth: (req, _res, next) => { req.user = { userName: 'Tester', userGroup: mockGroup }; next(); },
}));

const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const Customers = require('../../src/repositories/customer');
const Items = require('../../src/repositories/items');
const RateCard = require('../../src/repositories/rateCard');
const Transaction = require('../../src/repositories/transaction');

const app = express();
app.use(express.json());
app.use('/api/excel-upload', require('../../src/routes/ExcelUpload'));
app.use('/api/customers', require('../../src/routes/Customer'));
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ success: false, message: err.message }));

const post = (body) => request(app).post('/api/excel-upload').send({ openingDate: '2027-01-01', ...body });
const statuses = (rows) => rows.map((r) => `${r.row}:${r.status}`);

beforeEach(() => { mockGroup = 'Admin User'; });

const file = () => ({
  customers: [
    { row: 2, name: ' Asha  Prints ', mobile: 9876543210, group: 'customer', balance: '₹1,500', side: 'Dr' },
    { row: 3, name: 'Cash', group: 'Bank and Account', balance: 200, side: 'dr' },
    { row: 4, name: 'Bank', group: 'Bank and Account' },
    { row: 5, name: 'Paper House', mobile: '+91 98765 43211', group: 'Customer', type: 'Vendor', balance: 700, side: 'Cr' },
    { row: 6, name: 'asha prints', group: 'Customer' },
    { row: 7, name: 'Same Number', mobile: '9876543210', group: 'Customer' },
    { row: 8, name: 'No Side', group: 'Customer', balance: 10 },
    { row: 9, name: 'Short', mobile: '12345', group: 'Customer' },
  ],
  items: [
    { row: 2, name: 'Visiting Card', group: 'Cards' },
    { row: 3, name: 'Flex', group: 'Banners', unit: 'Sq Ft' },
    { row: 4, name: 'Mug', group: 'cards' },
    { row: 5, name: 'No Group' },
  ],
  prices: [
    { row: 2, name: 'visiting card', pricedBy: 'Quantity', from: 100, to: 499, rate: 3, gst: 18 },
    { row: 3, name: 'Visiting Card', pricedBy: 'Quantity', from: 500, fixed: 900 },
    { row: 4, name: 'Flex', pricedBy: 'Sq Ft', rate: 12, minSqft: 4 },
    { row: 5, name: 'Mug', rate: 150 },
    { row: 6, name: 'Unknown', rate: 5 },
  ],
});

test('checking saves nothing; saving adds only the good rows, and a second upload adds nothing', async () => {
  const check = await post(file());
  expect(check.status).toBe(200);
  expect(check.body.result.newGroups).toEqual({ customers: ['customer', 'Bank and Account'], items: ['Cards', 'Banners'] });
  expect(statuses(check.body.result.customers)).toEqual(['2:new', '3:new', '4:new', '5:new', '6:error', '7:error', '8:error', '9:error']);
  expect(statuses(check.body.result.items)).toEqual(['2:new', '3:new', '4:new', '5:error']);
  expect(statuses(check.body.result.prices)).toEqual(['2:new', '4:new', '5:new', '6:error']);
  for (const name of ['customers', 'items', 'ratecards', 'transactions', 'itemgroups', 'customergroups']) {
    expect(await mongoose.connection.collection(name).countDocuments()).toBe(0);
  }

  const saved = (await post({ ...file(), save: true })).body.result;
  expect(statuses(saved.customers).filter((s) => s.endsWith('saved'))).toHaveLength(4);
  const asha = await Customers.findOne({ Customer_name: 'Asha Prints' }).lean();
  expect(asha).toMatchObject({ Mobile_number: '9876543210', Customer_group: 'customer', Opening_balance: 1500 });
  expect((await Customers.findOne({ Customer_name: 'Bank' }).lean()).Mobile_number).toBeUndefined();
  expect((await Customers.findOne({ Customer_name: 'Paper House' }).lean()).PartyRoles).toEqual(['vendor']);
  const balance = await Transaction.findOne({ 'Journal_entry.Account_id': asha.Customer_uuid }).lean();
  expect(balance.Transaction_date.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  expect(balance.Journal_entry.map((l) => [l.Account_name, l.Type, l.Amount]))
    .toEqual([['Asha Prints', 'Debit', 1500], ['Opening Balance Equity', 'Credit', 1500]]);

  const card = await RateCard.findOne({ itemName: 'Visiting Card' }).lean();
  const item = await Items.findOne({ Item_name: 'Visiting Card' }).lean();
  expect(card).toMatchObject({ itemUuid: item.Item_uuid, category: 'Cards', pricingType: 'slab', gstPercent: 18 });
  expect(card.slabs).toEqual([
    { minQty: 100, maxQty: 499, ratePerPiece: 3, flatPrice: 0 }, { minQty: 500, maxQty: 0, ratePerPiece: 0, flatPrice: 900 },
  ]);
  expect(await RateCard.findOne({ itemName: 'Flex' }).lean()).toMatchObject({ pricingType: 'per_sqft', ratePerSqft: 12, minBillingSqft: 4 });
  expect((await Items.findOne({ Item_name: 'Mug' }).lean()).Item_group).toBe('Cards');

  const again = (await post({ ...file(), save: true })).body.result;
  expect([...again.customers, ...again.items, ...again.prices].some((r) => r.status === 'saved')).toBe(false);
  expect(await Transaction.countDocuments()).toBe(3);
  expect(again.newGroups).toEqual({ customers: [], items: [] });
});

test('an opening balance is added later to a customer without one, only once', async () => {
  await post({ customers: [{ row: 2, name: 'Asha', group: 'Customer' }], save: true });
  const later = (amount) => post({ customers: [{ row: 2, name: 'Asha', balance: amount, side: 'Cr' }], save: true });
  expect((await later(300)).body.result.customers[0]).toMatchObject({ status: 'saved', message: 'Opening balance added.' });
  expect((await later(900)).body.result.customers[0].status).toBe('skip');
  expect(await Customers.findOne({ Customer_name: 'Asha' }).lean()).toMatchObject({ Opening_balance: 300, Opening_balance_type: 'credit' });
  expect(await Transaction.countDocuments()).toBe(1);
});

test('a customer is not kept when the opening balance cannot be booked', async () => {
  const spy = jest.spyOn(Transaction, 'find').mockImplementationOnce(() => { throw new Error('down'); });
  const { body } = await post({ customers: [{ row: 2, name: 'Asha', group: 'Customer', balance: 5, side: 'Dr' }], save: true });
  spy.mockRestore();
  expect(body.result.customers[0].status).toBe('error');
  expect(await Customers.countDocuments()).toBe(0);
});

test('wrong quantity prices are explained', async () => {
  const price = async (...rows) => {
    const prices = rows.map((r, i) => ({ row: i + 2, name: 'Card', pricedBy: 'Quantity', rate: 1, ...r }));
    return (await post({ items: [{ row: 2, name: 'Card', group: 'Cards' }], prices })).body.result.prices[0].message;
  };
  expect(await price({ from: 1, to: 100 }, { from: 100 })).toMatch('overlaps');
  expect(await price({ from: 1 }, { from: 100 })).toMatch('overlaps');
  expect(await price({ from: 10, to: 5 })).toMatch('smaller');
  expect(await price({})).toMatch('From Qty is empty');
  expect(await price({ pricedBy: 'Piece' }, { pricedBy: 'Piece' })).toMatch('twice');
  expect(await price({ from: 1, rate: 'abc' })).toMatch('must be numbers');
});

test('only an admin may upload, with a proper date', async () => {
  expect((await post({ openingDate: 'soon' })).status).toBe(400);
  mockGroup = 'Office User';
  expect((await post(file())).status).toBe(403);
});

test('two parties without a mobile number can be added on the screen', async () => {
  await Customers.collection.createIndex({ Mobile_number: 1 }, { unique: true, sparse: true });
  for (const name of ['Cash', 'Bank']) {
    const res = await request(app).post('/api/customers/addCustomer').send({ Customer_name: name, Customer_group: 'Bank and Account' });
    expect(res.status).toBe(201);
  }
});
