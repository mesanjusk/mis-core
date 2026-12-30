#!/usr/bin/env node
/**
 * Copies the live MIS data into the new database.
 *
 *   OLD_MONGO_URI=... NEW_MONGO_URI=... node scripts/copy-database.js [mode]
 *
 *   --plan     (default) list what would be copied; writes nothing
 *   --copy     copy into an empty database, or one where the MIS was only started,
 *              then check it
 *   --recopy   empty a database THIS script filled earlier, or one with no orders,
 *              customers or accounts yet, copy again, check
 *   --recopy-mis  like --recopy for a database this script filled, but the website's
 *              web_… collections stay: for when sanjusk.in already uses the new one
 *   --check    only compare the two databases
 *   --fresh    empty the database this script filled, keeping only the logins and the
 *              indexes; needs NEW_MONGO_URI alone, and no copy is possible afterwards
 *   --remove-sample-cards  after --fresh: delete the Wedding Card item an earlier
 *              version of the MIS added by itself, if nobody has changed it
 *
 * The old database is only ever read. A target that already holds data is
 * refused unless this script put it there, so swapping the two addresses by
 * mistake cannot touch the live data. Documents are copied exactly as stored.
 *
 * The website sanjusk.in keeps its own web_… collections in the same database, and
 * the MIS reads its orders there, so those are copied too.
 *
 * Output holds counts and totals only, never names or numbers of people. In
 * GitHub Actions, where a public repository's logs are public, not even those.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const { MongoClient } = mongoose.mongo;
const MARKER = '_mis_core_copy';
const BATCH = 500;
// Names that differ between the old and the new database.
const OLD_NAMES = { taskgroups: ' taskgroups' };

const WEBSITE = 'web_';
// What the MIS writes by itself when it starts on an empty database.
const START_UP = new Set(['app_settings', 'counters', 'itemgroups', 'items', 'ledger_group_audits', 'ledger_groups', 'ratecards']);

// Amounts and counts are for the owner's eyes: not in a log others may read.
const shown = (value) => (process.env.GITHUB_ACTIONS === 'true' ? '(hidden)' : value);

/** Every collection the MIS uses, straight from its models, then the website's. */
function listCollections(oldNames) {
  const dir = path.join(__dirname, '../src/repositories');
  for (const file of fs.readdirSync(dir)) {
    require(path.join(dir, file));
  }
  const mis = mongoose.modelNames().map((modelName) => {
    const model = mongoose.model(modelName);
    const { name } = model.collection;
    return { name, oldName: OLD_NAMES[name] || name, schemaIndexes: model.schema.indexes() };
  });
  const website = [...oldNames].filter((name) => name.startsWith(WEBSITE))
    .map((name) => ({ name, oldName: name, schemaIndexes: [] }));
  const byName = (a, b) => a.name.localeCompare(b.name);
  return [...mis.sort(byName), ...website.sort(byName)];
}

async function identify(db) {
  const hello = await db.command({ hello: 1 });
  return `${[...(hello.hosts || [hello.me || ''])].sort().join(',')}/${db.databaseName}`;
}

async function listNames(db) {
  return new Set((await db.listCollections({ type: 'collection' }, { nameOnly: true }).toArray()).map((c) => c.name));
}

/** Count and fingerprint of the stored bytes, in _id order. */
async function fingerprint(collection) {
  const hash = crypto.createHash('sha256');
  let count = 0;
  for await (const doc of collection.find({}, { raw: true }).sort({ _id: 1 })) {
    hash.update(doc);
    count += 1;
  }
  return { count, hash: hash.digest('hex') };
}

async function copyCollection(from, to) {
  // promote*: false keeps whole numbers, decimals and dates as the same type.
  const cursor = from.find({}, { promoteValues: false, promoteLongs: false, bsonRegExp: true, batchSize: BATCH });
  let batch = [];
  const flush = async () => {
    if (!batch.length) return;
    await to.insertMany(batch, { ordered: false });
    batch = [];
  };
  for await (const doc of cursor) {
    batch.push(doc);
    if (batch.length >= BATCH) await flush();
  }
  await flush();
}

/** True when the MIS has only been started on this database, never used. */
async function onlyStartUpRecords(db, names, collections) {
  const known = new Set(collections.map(({ name }) => name));
  for (const name of names) {
    if (name.startsWith('system.')) continue;
    if (!(known.has(name) && START_UP.has(name)) && await db.collection(name).findOne({}, { projection: { _id: 1 } })) return false;
  }
  return true;
}

/** True for an MIS database with no orders or accounts yet, such as after importing only the users. */
async function noBusinessRecords(db, names, collections) {
  const known = new Set(collections.map(({ name }) => name));
  // Atlas adds an empty collection of its own when a database is made there.
  const foreign = [...names].filter((name) => !known.has(name) && !name.startsWith('system.'));
  for (const name of ['orders', 'transactions', 'customers', 'accounts', ...foreign]) {
    if (await db.collection(name).findOne({}, { projection: { _id: 1 } })) return false;
  }
  return true;
}

// Staff logins, and the website's own login with the roles that make it work.
const KEPT_WHEN_FRESH = new Set(['users', 'web_users', 'web_roles']);

/** Starts the new database without any old business records. */
async function startFresh({ newUri, runName = '', log = console.log }) {
  if (!newUri || !runName) throw new Error('Set NEW_MONGO_URI and COPY_RUN_NAME.');
  const client = new MongoClient(newUri);
  try {
    await client.connect();
    const db = client.db();
    const mark = await db.collection(MARKER).findOne({ _id: 'copy' });
    if (!mark) throw new Error('This database was not filled by this script. Nothing was changed.');
    if (mark.fresh) {
      log('This database was already started fresh; nothing was changed.');
      return { ok: true, skipped: true };
    }
    if (!(await db.collection('users').findOne({}, { projection: { _id: 1 } }))) throw new Error('There are no users to keep. Nothing was changed.');
    // Locked first: if this is cut short, no copy can fill the database again.
    await db.collection(MARKER).updateOne({ _id: 'copy' }, { $set: { fresh: 'started', startedAt: new Date() }, $addToSet: { runNames: runName } });
    const names = [...await listNames(db)].filter((name) => name !== MARKER && !name.startsWith('system.')).sort();
    for (const name of names) if (!KEPT_WHEN_FRESH.has(name)) await db.collection(name).deleteMany({});
    let left = 0;
    for (const name of names) {
      const count = await db.collection(name).countDocuments();
      if (count) log(`kept ${name.padEnd(24)} ${shown(count)}`);
      if (!KEPT_WHEN_FRESH.has(name)) left += count;
    }
    log(`${names.length} collections looked at, ${left} old records left in the others`);
    await db.collection(MARKER).updateOne({ _id: 'copy' }, { $set: { fresh: 'done', finishedAt: new Date() } });
    return { ok: left === 0 };
  } finally {
    await client.close();
  }
}

/** Deletes the built-in Wedding Card item, never one that staff made, changed or used. */
async function removeSampleCards({ newUri, log = console.log }) {
  if (!newUri) throw new Error('Set NEW_MONGO_URI.');
  const client = new MongoClient(newUri);
  try {
    await client.connect();
    const db = client.db();
    if (!(await db.collection(MARKER).findOne({ _id: 'copy' }))?.fresh) throw new Error('This database was not started fresh. Nothing was changed.');
    const items = db.collection('items');
    const item = await items.findOne({ Item_name: 'Wedding Card' });
    if (!item) {
      log('There is no Wedding Card item.');
      return { ok: true, removed: 0 };
    }
    const cards = item.weddingCardVariants || [];
    const untouched = cards.length === 272 && item.updatedAt - item.createdAt < 60000
      && cards.every((card) => !card.isDeleted && !card.imageUrl && !card.images?.length);
    const used = await db.collection('orders').findOne({ 'Items.Item': /wedding/i }, { projection: { _id: 1 } })
      || await db.collection('ratecards').findOne({ itemUuid: item.Item_uuid }, { projection: { _id: 1 } });
    if (!untouched || used) {
      log('The Wedding Card item was changed or used by staff; it stays.');
      return { ok: true, removed: 0 };
    }
    const { deletedCount } = await items.deleteOne({ _id: item._id, updatedAt: item.updatedAt });
    log(`Wedding Card item removed: ${deletedCount} (with its ${cards.length} card names). Items left: ${await items.countDocuments()}`);
    return { ok: true, removed: deletedCount };
  } finally {
    await client.close();
  }
}

/** The old indexes as they are, plus any plain (non-unique) one the code asks for. */
async function copyIndexes(from, to, schemaIndexes, notes) {
  const keyOf = (key) => JSON.stringify(key);
  const present = new Set();
  const existing = await from.indexes().catch(() => []);
  for (const { v: _v, ns: _ns, key, ...options } of existing) {
    present.add(keyOf(key));
    if (options.name !== '_id_') await to.createIndex(key, options);
  }
  for (const [key, options = {}] of schemaIndexes) {
    if (present.has(keyOf(key))) continue;
    if (options.unique) {
      // The live data has been working without it; adding it could refuse saves.
      notes.push(`${to.collectionName}: unique rule on ${Object.keys(key).join('+')} is not in the old database; left out`);
      continue;
    }
    if (options.expireAfterSeconds !== undefined) {
      // MongoDB would start deleting copied records by itself.
      notes.push(`${to.collectionName}: automatic deletion by ${Object.keys(key).join('+')} is not in the old database; left out`);
      continue;
    }
    const { background: _background, ...rest } = options;
    await to.createIndex(key, rest);
    present.add(keyOf(key));
  }
}

const sum = async (db, name, field) => {
  const [row] = await db.collection(name).aggregate([{ $group: { _id: null, total: { $sum: field } } }]).toArray();
  return Math.round(Number(row?.total || 0) * 100) / 100;
};

/** The figures a person can compare with the screens. */
async function businessTotals(db) {
  const [lastOrder] = await db.collection('orders').find({}, { projection: { Order_Number: 1 } })
    .sort({ Order_Number: -1 }).limit(1).toArray();
  const counter = await db.collection('counters').findOne({ _id: 'order_number' });
  return {
    orders: await db.collection('orders').countDocuments(),
    highestOrderNumber: Number(lastOrder?.Order_Number || 0),
    orderCounter: Number(counter?.seq || 0),
    transactions: await db.collection('transactions').countDocuments(),
    totalDebit: await sum(db, 'transactions', '$Total_Debit'),
    totalCredit: await sum(db, 'transactions', '$Total_Credit'),
    customers: await db.collection('customers').countDocuments(),
    accountBalances: await sum(db, 'accounts', '$Balance'),
    vendorLedgerRows: await db.collection('vendor_ledger').countDocuments(),
  };
}

async function compare(oldDb, newDb, collections, log) {
  const problems = [];
  for (const { name, oldName } of collections) {
    const [before, after] = await Promise.all([
      fingerprint(oldDb.collection(oldName)),
      fingerprint(newDb.collection(name)),
    ]);
    const same = before.hash === after.hash && before.count === after.count;
    log(`${same ? 'same     ' : 'DIFFERENT'}  ${name.padEnd(24)} old ${shown(before.count)}  new ${shown(after.count)}`);
    if (!same) problems.push(name);
  }
  const [before, after] = await Promise.all([businessTotals(oldDb), businessTotals(newDb)]);
  log('');
  for (const key of Object.keys(before)) {
    log(`${before[key] === after[key] ? 'same     ' : 'DIFFERENT'}  ${key.padEnd(24)} old ${shown(before[key])}  new ${shown(after[key])}`);
  }
  if (after.orderCounter < after.highestOrderNumber) {
    log('note: the order counter is behind the highest order number (the MIS corrects this itself when it hands out a number)');
  }
  return problems;
}

async function run({ oldUri, newUri, mode = '--plan', runName = '', log = console.log }) {
  if (!['--plan', '--copy', '--recopy', '--recopy-mis', '--check'].includes(mode)) throw new Error(`Unknown option ${mode}`);
  if (!oldUri || !newUri) throw new Error('Set OLD_MONGO_URI and NEW_MONGO_URI.');
  const oldClient = new MongoClient(oldUri, { readPreference: 'primary' });
  const newClient = new MongoClient(newUri);
  try {
    await Promise.all([oldClient.connect(), newClient.connect()]);
    const oldDb = oldClient.db();
    const newDb = newClient.db();
    // An address without "/name" silently opens a database called "test".
    for (const [label, db] of [['OLD_MONGO_URI', oldDb], ['NEW_MONGO_URI', newDb]]) {
      if (db.databaseName === 'test') throw new Error(`${label} has no database name in it.`);
    }
    if ((await identify(oldDb)) === (await identify(newDb))) throw new Error('Both addresses open the same database.');

    const oldNames = await listNames(oldDb);
    if (!oldNames.has('orders') || !oldNames.has('transactions')) {
      throw new Error('The old database has no orders and transactions. Check OLD_MONGO_URI.');
    }

    const keepWebsite = mode === '--recopy-mis';
    const collections = listCollections(oldNames).filter(({ name }) => !keepWebsite || !name.startsWith(WEBSITE));
    if (mode === '--check') {
      const problems = await compare(oldDb, newDb, collections, log);
      return { ok: !problems.length, problems };
    }

    const wanted = new Set(collections.map(({ oldName }) => oldName));
    log('Will copy:');
    for (const name of wanted) {
      log(`  ${name.trim().padEnd(24)} ${oldNames.has(name) ? shown(await oldDb.collection(name).estimatedDocumentCount()) : 'not in the old database'}`);
    }
    const left = [...oldNames].filter((name) => !wanted.has(name) && !name.startsWith('system.')).sort();
    log('\nWill NOT copy (stays in the old database):');
    for (const name of left) log(`  ${name.trim().padEnd(24)} ${shown(await oldDb.collection(name).estimatedDocumentCount())}`);
    const newNames = await listNames(newDb);
    const known = new Set(collections.map(({ name }) => name));
    log('\nIn the new database now:');
    for (const name of [...newNames].sort()) {
      if (name.startsWith('system.')) continue;
      log(`  ${JSON.stringify(name).padEnd(26)} ${shown(await newDb.collection(name).countDocuments())}${known.has(name) ? '' : '  (not used by the MIS or the website)'}`);
    }
    if (mode === '--plan') return { ok: true, left };

    const ours = newNames.has(MARKER);
    if (ours && (await newDb.collection(MARKER).findOne({ _id: 'copy' }))?.fresh) {
      throw new Error('The new database was started fresh on purpose. Nothing was changed.');
    }
    if (runName && ours) {
      const last = await newDb.collection(MARKER).findOne({ _id: 'copy' });
      if ((last?.runNames || []).includes(runName)) {
        log(`Copy "${runName}" was already started once; nothing was changed.`);
        return { ok: Boolean(last.finishedAt) && !last.problems?.length, problems: last.problems || [], skipped: true };
      }
    }
    if (keepWebsite && !ours) throw new Error('--recopy-mis needs a database this script filled before. Nothing was changed.');
    const replaceable = mode === '--recopy' ? noBusinessRecords : onlyStartUpRecords;
    if (!ours && !(await replaceable(newDb, newNames, collections))) throw new Error('The new database already has data that this script did not put there. Nothing was changed.');
    if (ours && mode === '--copy') throw new Error('The new database was already filled. Use --recopy to replace it.');

    await newDb.collection(MARKER).updateOne({ _id: 'copy' }, {
      $set: { startedAt: new Date(), finishedAt: null, problems: [] },
      ...(runName ? { $addToSet: { runNames: runName } } : {}),
    }, { upsert: true });
    if (newNames.size) {
      for (const name of newNames) {
        if (name === MARKER || name.startsWith('system.') || (keepWebsite && name.startsWith(WEBSITE))) continue;
        await newDb.collection(name).drop();
      }
    }

    log('');
    const notes = [];
    for (const { name, oldName, schemaIndexes } of collections) {
      const from = oldDb.collection(oldName);
      const to = newDb.collection(name);
      await newDb.createCollection(name);
      await copyCollection(from, to);
      await copyIndexes(from, to, schemaIndexes, notes);
      log(`copied ${name}`);
    }
    for (const note of notes) log(`note: ${note}`);

    log('\nChecking every record…');
    const problems = await compare(oldDb, newDb, collections, log);
    await newDb.collection(MARKER).updateOne({ _id: 'copy' }, { $set: { finishedAt: new Date(), problems } });
    return { ok: !problems.length, problems };
  } finally {
    await Promise.allSettled([oldClient.close(), newClient.close()]);
  }
}

module.exports = { run, startFresh, removeSampleCards };

if (require.main === module) {
  const { OLD_MONGO_URI: oldUri, NEW_MONGO_URI: newUri, COPY_RUN_NAME: runName } = process.env;
  const mode = process.argv[2];
  const jobs = { '--fresh': startFresh, '--remove-sample-cards': removeSampleCards };
  (jobs[mode] || run)({ oldUri, newUri, mode, runName })
    .then(({ ok, problems = [] }) => {
      console.log(ok ? '\nDone.' : `\nNOT the same: ${problems.join(', ')}. If the old MIS was still running, stop it and copy again.`);
      process.exit(ok ? 0 : 1);
    })
    .catch((error) => {
      // Driver errors can quote the address, which holds the password.
      console.error(`Stopped: ${String(error.message).replace(/mongodb(\+srv)?:\/\/\S+/g, '[address]')}`);
      process.exit(1);
    });
}
