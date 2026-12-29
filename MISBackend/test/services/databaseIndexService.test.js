const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
require('../helpers/mongoSetup');
const { ensureDeclaredIndexes } = require('../../src/services/databaseIndexService');
const { ensureSchemaIntegrityIndexes } = require('../../src/services/schemaIntegrityIndexService');

const dir = path.join(__dirname, '../../src/repositories');
fs.readdirSync(dir).filter((f) => f.endsWith('.js')).forEach((f) => require(path.join(dir, f)));
const models = Object.values(mongoose.models);
const Orders = mongoose.model('Orders');
const Message = mongoose.model('Message');
const Transaction = mongoose.model('Transaction');

// Mongoose builds indexes by itself outside production; start without any.
beforeEach(async () => {
  await Promise.all(models.map((m) => m.init().catch(() => {})));
  await Promise.all(models.map((m) => m.collection.dropIndexes().catch(() => {})));
});

const names = async (model) => (await model.collection.indexes()).map((i) => i.name);

test('no model declares the same index twice, or one that a longer index already covers', () => {
  const wasted = [];
  for (const model of models) {
    const declared = model.schema.indexes().map(([key, options]) => ({ fields: Object.entries(key).map(String), options }));
    declared.forEach((a, i) => declared.forEach((b, j) => {
      if (i === j || a.options.unique || b.options.partialFilterExpression || b.options.sparse) return;
      const covered = a.fields.every((field, at) => field === b.fields[at]);
      if (covered && (a.fields.length < b.fields.length || i > j)) wasted.push(`${model.modelName}: ${a.fields} / ${b.fields}`);
    }));
  }
  expect(wasted).toEqual([]);
});

test('builds every declared index beside the integrity ones, then has nothing left to do', async () => {
  await ensureSchemaIntegrityIndexes();
  const first = await ensureDeclaredIndexes();
  expect(first.failed).toEqual([]);
  expect(first.notInCode).toEqual([]);
  expect(first.created.length).toBeGreaterThan(100);
  expect(await ensureDeclaredIndexes()).toEqual({ created: [], failed: [], notInCode: [] });
});

test('duplicate records are reported without their values, and lookups still get an index', async () => {
  const row = (n) => ({ Order_uuid: 'secret-value', Order_Number: n, Customer_uuid: 'c' });
  await Orders.collection.insertMany([row(1), row(2)]);
  const report = await ensureDeclaredIndexes([Orders]);
  expect(report.failed).toEqual([{ index: 'orders.Order_uuid_1', code: 11000, reason: 'duplicate records' }]);
  expect(JSON.stringify(report)).not.toContain('secret-value');
  expect(await names(Orders)).toContain('Order_uuid_1');
  expect(await Orders.collection.countDocuments()).toBe(2);
});

test('adds the unique rule beside an older plain index and never drops an index', async () => {
  await Message.collection.createIndex({ messageId: 1 }, { sparse: true });
  await Message.collection.createIndex({ filename: 1 });
  const report = await ensureDeclaredIndexes([Message]);
  expect(report.failed).toEqual([]);
  expect(report.notInCode).toEqual(['messages.filename_1']);
  expect(await names(Message)).toEqual(expect.arrayContaining(['messageId_1', 'messageId_unique', 'filename_1']));
});

test('messages without an id are not treated as duplicates of each other', async () => {
  await ensureDeclaredIndexes([Message]);
  await Message.create([{ text: 'a', messageId: '' }, { text: 'b', messageId: '' }, { text: 'c' }, { text: 'd' }]);
  await Message.create({ text: 'e', messageId: 'wamid.1' });
  await expect(Message.create({ text: 'e', messageId: 'wamid.1' })).rejects.toMatchObject({ code: 11000 });
});

test.each([
  ['orders of a customer', Orders, { Customer_uuid: 'c' }, { createdAt: -1 }],
  ['orders by design file', Orders, { 'driveFile.fileId': 'f' }, {}],
  ['orders assigned to a person', Orders, { stage: { $nin: ['delivered'] }, $or: [{ assignedTo: new mongoose.Types.ObjectId() }, { 'Status.Assigned': 'Asha' }] }, {}],
  ['a ledger, newest first', Transaction, { 'Journal_entry.Account_id': 'a' }, { Transaction_date: -1 }],
  ['the day book', Transaction, { Transaction_date: { $gte: new Date(0) } }, { Transaction_date: -1 }],
  ['the WhatsApp inbox', Message, {}, { timestamp: -1, time: -1, createdAt: -1 }],
  ['a message by its id', Message, { messageId: 'wamid.1' }, {}],
])('%s uses an index and needs no sorting in memory', async (_name, model, filter, sort) => {
  await ensureDeclaredIndexes([model]);
  const plan = JSON.stringify((await model.find(filter).sort(sort).explain('queryPlanner')).queryPlanner.winningPlan);
  expect(plan).toContain('IXSCAN');
  expect(plan).not.toContain('COLLSCAN');
  expect(plan).not.toContain('"stage":"SORT"');
});
