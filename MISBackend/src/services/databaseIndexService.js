/**
 * Builds the indexes the models declare, in production too.
 *
 * Mongoose's autoIndex is off in production, so an index written in a model
 * was never created there and its queries read the whole collection. This only
 * adds what is missing: it never drops or changes an index, and one that
 * cannot be built is reported without stopping the server.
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

  for (const index of present) {
    if (index.name && index.name !== '_id_' && !declared.some(([key]) => sameKey(index.key, key))) {
      report.notInCode.push(`${collection.collectionName}.${index.name}`);
    }
  }
}

async function ensureDeclaredIndexes(models = loadModels()) {
  const report = { created: [], failed: [], notInCode: [] };
  // One at a time, so a small database server stays free for people.
  for (const model of models) {
    try {
      await ensureModelIndexes(model, report);
    } catch (err) {
      report.failed.push({ index: model.collection.collectionName, code: err.code, reason: err.codeName || err.name });
    }
  }
  if (report.failed.length) logger.error({ failed: report.failed }, 'Some database indexes could not be created');
  logger.info({ created: report.created, notInCode: report.notInCode }, 'Database indexes checked');
  return report;
}

module.exports = { ensureDeclaredIndexes };
