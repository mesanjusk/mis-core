/**
 * Builds the indexes the models declare, in production too.
 *
 * Mongoose's autoIndex is off in production, so an index written in a model
 * was never created there and its queries read the whole collection. This adds
 * what is missing, and one that cannot be built is reported without stopping
 * the server.
 *
 * An index is dropped only when it is no longer in the code AND a longer one of
 * the same model starts with the same fields: it answers nothing the longer one
 * does not, yet slows down every save. Any other index is only reported.
 */
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const logger = require('../utils/logger');

const MODELS_DIR = path.join(__dirname, '../repositories');

const sameKey = (a, b) => JSON.stringify(Object.entries(a)) === JSON.stringify(Object.entries(b));
const defaultName = (key) => Object.entries(key).map(([field, order]) => `${field}_${order}`).join('_');
const isDuplicateData = (err) => err.code === 11000 || err.code === 11001;

/** Every model, including those only loaded when a route first needs them. */
function loadModels() {
  for (const file of fs.readdirSync(MODELS_DIR)) {
    if (file.endsWith('.js')) require(path.join(MODELS_DIR, file));
  }
  return Object.values(mongoose.models);
}

async function existingIndexes(collection) {
  try {
    return await collection.indexes();
  } catch (err) {
    if (err.codeName === 'NamespaceNotFound' || err.code === 26) return [];
    throw err;
  }
}

const RULES = ['unique', 'sparse', 'partialFilterExpression', 'expireAfterSeconds', 'collation'];
const isPlain = (index) => !RULES.some((rule) => index[rule] !== undefined && index[rule] !== false)
  && Object.values(index.key).every((order) => order === 1 || order === -1);

/** Whether `longer` can do everything the plain index `index` does. */
function covers(longer, index) {
  const fields = Object.entries(index.key);
  const other = Object.entries(longer.key);
  if (longer === index || other.length <= fields.length || !isPlain(longer)) return false;
  // An index is read in both directions, so all orders may be the other way round.
  const turn = other[0][1] * fields[0][1];
  return fields.every(([field, order], i) => other[i][0] === field && other[i][1] === order * turn);
}

async function ensureModelIndexes(model, report) {
  const { collection } = model;
  const present = await existingIndexes(collection);
  const declared = model.schema.indexes();

  for (const [key, { background: _background, ...options }] of declared) {
    const matches = present.filter((index) => sameKey(index.key, key));
    if (matches.some((index) => !options.unique || index.unique)) continue;

    // A plain index on the same fields already holds the default name.
    const name = options.name || (matches.length ? `${defaultName(key)}_unique` : defaultName(key));
    const label = `${collection.collectionName}.${name}`;
    try {
      await collection.createIndex(key, { ...options, name });
      present.push({ key, unique: options.unique });
      report.created.push(label);
    } catch (err) {
      // The driver's message can quote a customer's data; the code cannot.
      report.failed.push({ index: label, code: err.code, reason: isDuplicateData(err) ? 'duplicate records' : err.codeName });
      if (!isDuplicateData(err) || matches.length) continue;
      // Lookups still need to be fast while the duplicates are sorted out.
      const plainName = defaultName(key);
      await collection.createIndex(key, { name: plainName });
      present.push({ key });
      report.created.push(`${collection.collectionName}.${plainName}`);
    }
  }

  // As the database has them now: one that failed to build covers nothing.
  const inCode = (index) => declared.some(([key]) => sameKey(index.key, key));
  const now = await existingIndexes(collection);
  for (const index of now) {
    if (index.name === '_id_' || inCode(index)) continue;
    const label = `${collection.collectionName}.${index.name}`;
    if (isPlain(index) && now.some((longer) => inCode(longer) && covers(longer, index))) {
      await collection.dropIndex(index.name);
      report.dropped.push(label);
    } else {
      report.notInCode.push(label);
    }
  }
}

async function ensureDeclaredIndexes(models = loadModels()) {
  const report = { created: [], failed: [], dropped: [], notInCode: [] };
  // One at a time, so a small database server stays free for people.
  for (const model of models) {
    try {
      await ensureModelIndexes(model, report);
    } catch (err) {
      report.failed.push({ index: model.collection.collectionName, code: err.code, reason: err.codeName || err.name });
    }
  }
  if (report.failed.length) logger.error({ failed: report.failed }, 'Some database indexes could not be created');
  logger.info({ created: report.created, dropped: report.dropped, notInCode: report.notInCode }, 'Database indexes checked');
  return report;
}

module.exports = { ensureDeclaredIndexes };
