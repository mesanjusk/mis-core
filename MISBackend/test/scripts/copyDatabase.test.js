const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { run } = require('../../scripts/copy-database');

const { MongoClient, Double, Long, Int32, Decimal128 } = mongoose.mongo;
let servers;
let client;
let oldUri;
let newUri;
let oldDb;
let newDb;
const quiet = () => {};
const go = (mode, extra = {}) => run({ oldUri, newUri, mode, log: quiet, ...extra });

beforeAll(async () => {
  servers = await Promise.all([MongoMemoryServer.create(), MongoMemoryServer.create()]);
  oldUri = servers[0].getUri('live');
  newUri = servers[1].getUri('core');
  client = [await MongoClient.connect(oldUri), await MongoClient.connect(newUri)];
  [oldDb, newDb] = [client[0].db(), client[1].db()];
}, 60_000);

afterAll(async () => {
  await Promise.all(client.map((c) => c.close()));
  await Promise.all(servers.map((s) => s.stop()));
});

beforeEach(async () => {
  await Promise.all([oldDb.dropDatabase(), newDb.dropDatabase()]);
  await oldDb.collection('orders').insertMany(Array.from({ length: 1201 }, (_, i) => ({ Order_uuid: `o${i}`, Order_Number: i + 1, Amount: new Double(5) })));
  await oldDb.collection('orders').createIndex({ Order_Number: 1 }, { unique: true });
  await oldDb.collection('transactions').insertOne({ Total_Debit: new Double(100), Total_Credit: new Int32(100), big: Long.fromString('9007199254740993'), exact: Decimal128.fromString('1.10'), when: new Date(0), 'a.b': 1 });
  await oldDb.collection('counters').insertOne({ _id: 'order_number', seq: 1201 });
  await oldDb.collection(' taskgroups').insertOne({ Task_group: 'Design' });
  await oldDb.collection('enquiries').insertOne({ removed: true });
  await oldDb.collection('web_cart_orders').insertOne({ orderUuid: 'w1' });
  await oldDb.collection('web_cart_orders').createIndex({ orderUuid: 1 }, { unique: true });
});

test('the plan writes nothing and names what stays behind', async () => {
  const { left } = await go('--plan');
  expect(left).toEqual(['enquiries']);
  expect(await newDb.listCollections().toArray()).toEqual([]);
});

test('copies every record exactly, with its indexes, and leaves removed features behind', async () => {
  expect(await go('--copy')).toEqual({ ok: true, problems: [] });
  expect(await newDb.collection('orders').countDocuments()).toBe(1201);
  expect(await newDb.collection('taskgroups').countDocuments()).toBe(1);
  const raw = { promoteValues: false };
  expect(await newDb.collection('transactions').findOne({}, raw)).toEqual(await oldDb.collection('transactions').findOne({}, raw));
  const indexes = await newDb.collection('orders').indexes();
  expect(indexes.find((index) => index.name === 'Order_Number_1').unique).toBe(true);
  expect(indexes.some((index) => index.name === 'Customer_uuid_1_createdAt_-1')).toBe(true);
  const names = (await newDb.listCollections().toArray()).map((c) => c.name);
  expect(names).not.toEqual(expect.arrayContaining(['enquiries']));
  // The website's orders: the MIS turns them into its own orders.
  expect(await newDb.collection('web_cart_orders').findOne()).toEqual(await oldDb.collection('web_cart_orders').findOne());
  expect((await newDb.collection('web_cart_orders').indexes()).find((index) => index.name === 'orderUuid_1').unique).toBe(true);
});

test('--check notices one changed record', async () => {
  await go('--copy');
  await oldDb.collection('orders').updateOne({ Order_Number: 7 }, { $set: { Amount: 6 } });
  expect(await go('--check')).toEqual({ ok: false, problems: ['orders'] });
});

test('--recopy brings a filled copy up to date', async () => {
  await go('--copy');
  await oldDb.collection('orders').insertOne({ Order_Number: 1202 });
  await expect(go('--copy')).rejects.toThrow(/already filled/);
  expect((await go('--recopy')).ok).toBe(true);
  expect(await newDb.collection('orders').countDocuments()).toBe(1202);
});

test('swapped addresses never touch the live data', async () => {
  await go('--copy');
  for (const mode of ['--copy', '--recopy']) {
    await expect(go(mode, { oldUri: newUri, newUri: oldUri })).rejects.toThrow(/did not put there/);
  }
  expect(await oldDb.collection('orders').countDocuments()).toBe(1201);
  expect(await oldDb.collection('enquiries').countDocuments()).toBe(1);
});

test('refuses the same database twice, and an address without a database name', async () => {
  await expect(go('--copy', { newUri: oldUri })).rejects.toThrow(/same database/);
  await expect(go('--copy', { newUri: servers[1].getUri() })).rejects.toThrow(/no database name/);
});

test('in GitHub Actions the log shows no business figures', async () => {
  const lines = [];
  process.env.GITHUB_ACTIONS = 'true';
  try { await go('--copy', { log: (line) => lines.push(line) }); } finally { delete process.env.GITHUB_ACTIONS; }
  expect(lines.join('\n')).toMatch(/same +totalDebit/);
  expect(lines.join('\n')).not.toMatch(/1201|100/);
});

describe('a new database that is not empty', () => {
  test('is filled when the MIS was only started on it', async () => {
    await newDb.collection('items').insertOne({ Item_name: 'made at start-up' });
    await newDb.createCollection('orders');
    expect((await go('--copy')).ok).toBe(true);
    expect(await newDb.collection('items').countDocuments()).toBe(0);
  });

  test.each(['orders', 'users', 'another_app'])('is refused, untouched, when %s has records', async (name) => {
    await newDb.collection('items').insertOne({ Item_name: 'x' });
    await newDb.collection(name).insertOne({ mine: true });
    await expect(go('--copy')).rejects.toThrow(/did not put there/);
    expect(await newDb.collection(name).countDocuments()).toBe(1);
    expect(await newDb.collection('items').countDocuments()).toBe(1);
  });

  test('--recopy replaces hand-imported users, but not a database with business records', async () => {
    await newDb.collection('users').insertOne({ User_name: 'imported' });
    expect((await go('--recopy')).ok).toBe(true);
    expect(await newDb.collection('users').countDocuments()).toBe(0);

    await newDb.dropDatabase();
    await newDb.collection('customers').insertOne({ mine: true });
    await expect(go('--recopy')).rejects.toThrow(/did not put there/);
    expect(await newDb.collection('customers').countDocuments()).toBe(1);
  });
});

test('a named copy is made once, so a restart cannot erase newer entries', async () => {
  expect((await go('--copy', { runName: 'trial1' })).ok).toBe(true);
  await newDb.collection('orders').insertOne({ Order_uuid: 'later' });
  for (const mode of ['--copy', '--recopy', '--recopy-mis']) {
    expect(await go(mode, { runName: 'trial1' })).toMatchObject({ ok: true, skipped: true });
  }
  expect(await newDb.collection('orders').countDocuments({ Order_uuid: 'later' })).toBe(1);
  expect((await go('--recopy', { runName: 'final' })).ok).toBe(true);
  expect(await newDb.collection('orders').countDocuments({ Order_uuid: 'later' })).toBe(0);
  expect((await go('--recopy', { runName: 'trial1' })).skipped).toBe(true);
});

test('recopy-mis renews the MIS records and leaves the website alone', async () => {
  await expect(go('--recopy-mis')).rejects.toThrow('filled before');
  await go('--copy');
  await newDb.collection('web_cart_orders').insertOne({ orderUuid: 'placed-on-new' });
  await oldDb.collection('transactions').insertOne({ Total_Debit: new Double(7), Total_Credit: new Double(7) });
  expect(await go('--recopy-mis')).toEqual({ ok: true, problems: [] });
  expect(await newDb.collection('transactions').countDocuments()).toBe(2);
  expect(await newDb.collection('web_cart_orders').countDocuments()).toBe(2);
});

describe('copy from inside the trial server', () => {
  const { copyOnStart, readRequest } = require('../../src/utils/copyOnStart');
  const before = process.env.TEST_MODE;
  afterEach(() => { if (before === undefined) delete process.env.TEST_MODE; else process.env.TEST_MODE = before; });

  test('never runs on a live MIS, without a name, or for an unknown choice', () => {
    const env = { OLD_MONGO_URI: 'x', COPY_ON_START: 'recopy:final' };
    process.env.TEST_MODE = 'false';
    expect(readRequest(env).refused).toMatch('TEST_MODE');
    process.env.TEST_MODE = 'true';
    expect(readRequest(env)).toEqual({ mode: '--recopy', runName: 'final' });
    expect(readRequest({})).toBeNull();
    expect(readRequest({ ...env, COPY_ON_START: 'recopy' }).refused).toMatch('name');
    expect(readRequest({ ...env, COPY_ON_START: 'erase:all' }).refused).toBeTruthy();
    expect(readRequest({ COPY_ON_START: 'plan' }).refused).toMatch('OLD_MONGO_URI');
  });

  test('fills the database the server uses and never prints an address', async () => {
    process.env.TEST_MODE = 'true';
    const lines = [];
    const env = { ...process.env, OLD_MONGO_URI: oldUri, MONGO_URI: newUri, COPY_ON_START: 'copy:trial1' };
    expect(await copyOnStart(env, (line) => lines.push(line))).toBe(0);
    expect(await newDb.collection('orders').countDocuments()).toBe(1201);
    expect(await copyOnStart(env, (line) => lines.push(line))).toBe(0);
    expect(lines.join('\n')).toMatch('already started once');
    expect(await copyOnStart({ ...env, OLD_MONGO_URI: 'mongodb://u:secret@127.0.0.1:1/x?serverSelectionTimeoutMS=300', COPY_ON_START: 'plan' }, (line) => lines.push(line))).toBe(1);
    expect(lines.join('\n')).not.toMatch(/mongodb:|secret/);
  }, 60_000);
});

test('an empty collection made by Atlas is no obstacle, one with records is', async () => {
  await newDb.createCollection('test');
  await newDb.collection('users').insertOne({ User_name: 'imported' });
  await newDb.collection('other_app').insertOne({ keep: 1 });
  await expect(go('--recopy')).rejects.toThrow('Nothing was changed');
  expect(await newDb.collection('users').countDocuments()).toBe(1);
  await newDb.collection('other_app').drop();
  expect((await go('--recopy')).ok).toBe(true);
});

test('never adds an index that would delete copied records by itself', async () => {
  await oldDb.collection('public_invoices').insertOne({ shareToken: 'a', expiresAt: new Date(0) });
  await oldDb.collection('whatsappPendingInputs').insertOne({ expiresAt: new Date(0) });
  expect((await go('--copy')).ok).toBe(true);
  for (const { name } of await newDb.listCollections().toArray()) {
    const indexes = await newDb.collection(name).indexes();
    expect(indexes.filter((index) => index.expireAfterSeconds !== undefined)).toEqual([]);
  }
  expect(require('../../src/repositories/publicInvoice').schema.indexes()
    .some(([, options]) => options.expireAfterSeconds !== undefined)).toBe(false);
});

test('a fresh start keeps only the logins and locks out later copies', async () => {
  const { startFresh } = require('../../scripts/copy-database');
  const fresh = (runName = 'fresh1') => startFresh({ newUri, runName, log: quiet });
  await newDb.collection('orders').insertOne({ keep: 1 });
  await expect(fresh()).rejects.toThrow('not filled by this script');
  await newDb.dropDatabase();
  await oldDb.collection('users').insertOne({ User_name: 'staff' });
  await oldDb.collection('web_users').insertOne({ name: 'admin' });
  await go('--copy');
  expect(await fresh()).toEqual({ ok: true });
  for (const name of ['orders', 'transactions', 'counters', 'web_cart_orders']) {
    expect(await newDb.collection(name).countDocuments()).toBe(0);
  }
  expect(await newDb.collection('users').countDocuments()).toBe(1);
  expect(await newDb.collection('web_users').countDocuments()).toBe(1);
  expect((await newDb.collection('orders').indexes()).some((index) => index.name === 'Order_Number_1')).toBe(true);
  // The old database is untouched, and new work is never erased or mixed with old data.
  expect(await oldDb.collection('orders').countDocuments()).toBe(1201);
  await newDb.collection('orders').insertOne({ Order_Number: 1 });
  expect(await fresh('fresh2')).toMatchObject({ skipped: true });
  for (const mode of ['--copy', '--recopy', '--recopy-mis']) await expect(go(mode)).rejects.toThrow('started fresh');
  expect(await newDb.collection('orders').countDocuments()).toBe(1);
});

test('only the untouched built-in Wedding Card item is removed', async () => {
  const { startFresh, removeSampleCards } = require('../../scripts/copy-database');
  const remove = () => removeSampleCards({ newUri, log: quiet });
  await newDb.dropDatabase();
  await oldDb.collection('users').insertOne({ User_name: 'staff' });
  await go('--copy');
  await expect(remove()).rejects.toThrow('not started fresh');
  await startFresh({ newUri, runName: 'cards', log: quiet });
  const at = new Date();
  const sample = () => ({
    Item_uuid: 'w', Item_name: 'Wedding Card', createdAt: at, updatedAt: at,
    weddingCardVariants: Array.from({ length: 272 }, (_, i) => ({ brand: 'M', code: String(1000 + i), isDeleted: false })),
  });
  const items = newDb.collection('items');
  await items.insertMany([sample(), { Item_name: 'Flex' }]);
  expect(await remove()).toEqual({ ok: true, removed: 1 });
  expect(await items.distinct('Item_name')).toEqual(['Flex']);
  // Changed later, or already in an order: it stays.
  await items.insertOne({ ...sample(), updatedAt: new Date(at.getTime() + 3600000) });
  expect(await remove()).toEqual({ ok: true, removed: 0 });
  await items.updateOne({ Item_name: 'Wedding Card' }, { $set: { updatedAt: at } });
  await newDb.collection('orders').insertOne({ Order_Number: 2, Items: [{ Item: 'Wedding Card' }] });
  expect(await remove()).toEqual({ ok: true, removed: 0 });
});
