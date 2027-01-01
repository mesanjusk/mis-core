/**
 * Adds customers, items, prices, orders and enquiries from the rows of an Excel file.
 *
 * Nothing already in the MIS is changed: a name that exists is skipped, so the same
 * file can be uploaded again after fixing a few rows. The one addition to an
 * existing customer is an opening balance when they have none yet.
 */
const { v4: uuid } = require('uuid');
const Customers = require('../repositories/customer');
const Customergroup = require('../repositories/customergroup');
const Items = require('../repositories/items');
const Itemgroup = require('../repositories/itemgroup');
const RateCard = require('../repositories/rateCard');
const Transaction = require('../repositories/transaction');
const { OPENING_BALANCE_SOURCE, postCustomerOpeningBalance } = require('./customerOpeningBalanceService');
const { nameKey } = require('../constants/ledgerGroups');
const meanings = require('../utils/listMeanings');
const { knownCompany } = require('./companyContextService');
const { loadHierarchy } = require('./ledgerGroupHierarchy');
const { KINDS, kindOf, ownGroup } = require('./ledgerService');
const { readOrders, saveOrder } = require('./orderUploadService');
const { WEDDING_CARD_NAME } = require('../utils/weddingCardItems');
const logger = require('../utils/logger');

const MAX_ROWS = 5000;
const text = (value) => String(value ?? '').trim().replace(/\s+/g, ' ');
const keyOf = (value) => text(value).toLowerCase();

/** A number typed with ₹ or commas; blank is 0 and anything else unreadable is NaN. */
const number = (value) => {
  const clean = text(value).replace(/₹|,|\s/g, '');
  return clean === '' ? 0 : Number(clean);
};
const isAmount = (value) => Number.isFinite(value) && value >= 0;

/** Ten digits, '' when blank, null when it is not a mobile number. */
function mobileOf(value) {
  let digits = text(value).replace(/[\s()+-]/g, '');
  if (!digits) return '';
  if (/^91\d{10}$/.test(digits)) digits = digits.slice(2);
  if (/^0\d{10}$/.test(digits)) digits = digits.slice(1);
  return /^\d{10}$/.test(digits) ? digits : null;
}

const ROLES = { '': ['customer'], customer: ['customer'], vendor: ['vendor'], both: ['customer', 'vendor'] };
const SIDES = { dr: 'debit', debit: 'debit', cr: 'credit', credit: 'credit' };
const ITEM_TYPES = {
  '': '', finished: 'finished_item', 'finished item': 'finished_item', service: 'service',
  'raw material': 'raw_material', consumable: 'consumable',
};
const PRICED_BY = {
  '': 'per_piece', piece: 'per_piece', 'per piece': 'per_piece', 'sq ft': 'per_sqft', sqft: 'per_sqft',
  'per sq ft': 'per_sqft', quantity: 'slab', qty: 'slab',
};

const report = (row, name, status, message = '') => ({ row: Number(row.row) || 0, name, status, message });
const reasonOf = (error, what) => {
  logger.error({ err: error?.message }, `Excel upload: ${what} not saved`);
  return error?.code === 11000 ? 'Already there; someone added it just now.' : 'Could not be saved. Upload the file again to retry.';
};

/** Existing groups by name, and the missing ones the file asks for. */
async function groupsFor(Model, extra = '') {
  const known = new Map();
  for (const group of await Model.find({}).select(`${Model === Itemgroup ? 'Item_group' : 'Customer_group'} ${extra}`).lean()) {
    const name = group.Item_group || group.Customer_group;
    if (name) known.set(keyOf(name), { ...group, name });
  }
  const missing = new Map();
  return {
    missing,
    /** The group's spelling in the MIS, or the first spelling in the file. */
    name(value) {
      const key = keyOf(value);
      if (!known.has(key) && !missing.has(key)) missing.set(key, text(value));
      return known.get(key)?.name || missing.get(key);
    },
    get: (value) => known.get(keyOf(value)),
  };
}

/**
 * The customer group and the ledger group of a row. Most files name only the ledger
 * group (Sundry Debtors); one typed under Customer Group by mistake counts too.
 */
function ledgerReader(tree, groups) {
  return async (row) => {
    const typed = text(row.group), known = groups.get(typed);
    const named = (value) => tree.rows.filter((g) => nameKey(g.group_name) === nameKey(value));
    const wanted = text(row.ledger) || (typed && !known && named(typed).length ? typed : '');
    if (!wanted) return typed ? { group: groups.name(typed), ledger: '' } : { message: 'Ledger group is empty.' };
    const found = named(wanted);
    if (found.length !== 1) return { message: found.length ? `There are ${found.length} ledger groups named ${wanted}. Rename one first.` : `There is no ledger group named ${wanted}. Check the spelling.` };
    const kind = kindOf(tree, found[0].group_uuid);
    try {
      const group = text(row.ledger) && typed ? typed : meanings.customerGroupName(KINDS[kind]?.purpose || 'regular');
      const ledger = await ownGroup(tree, found[0].group_uuid, group);
      return { group: groups.name(group), ledger, vendor: kind === 'supplier', shown: found[0].group_name };
    } catch (error) {
      if (!error.isOperational) throw error;
      return { message: error.message };
    }
  };
}

async function readCustomers(rows, groups) {
  if (!rows.length) return [];
  await meanings.ensureFresh();
  const ledgerOf = ledgerReader(await loadHierarchy(await knownCompany()), groups);
  const [existing, balances] = await Promise.all([
    Customers.find({}).select('Customer_uuid Customer_name Mobile_number Opening_balance').lean(),
    Transaction.distinct('Journal_entry.Account_id', { Source: OPENING_BALANCE_SOURCE }),
  ]);
  const byName = new Map(existing.map((c) => [keyOf(c.Customer_name), c]));
  const mobiles = new Map(existing.filter((c) => c.Mobile_number).map((c) => [mobileOf(c.Mobile_number) || c.Mobile_number, c.Customer_name]));
  const posted = new Set(balances);
  const seen = new Set();
  const read = async (row) => {
    const name = text(row.name);
    const error = (message) => ({ report: report(row, name, 'error', message) });
    if (!name) return error('Name is empty.');
    if (seen.has(keyOf(name))) return error('This name is in the sheet twice.');
    seen.add(keyOf(name));
    const amount = number(row.balance);
    if (!isAmount(amount)) return error('Opening balance must be a number, without a minus sign. Use Dr or Cr.');
    const side = SIDES[keyOf(row.side)];
    if (amount > 0 && !side) return error('Write Dr or Cr for the opening balance.');

    const old = byName.get(keyOf(name));
    if (old) {
      if (!amount) return { report: report(row, name, 'skip', 'Already in the MIS.') };
      if (old.Opening_balance > 0 || posted.has(old.Customer_uuid)) {
        return { report: report(row, name, 'skip', 'Already in the MIS with an opening balance; not changed.') };
      }
      return { report: report(row, name, 'new', 'Already in the MIS; the opening balance will be added.'), old, amount, side };
    }
    const mobile = mobileOf(row.mobile);
    if (mobile === null) return error('Mobile number must have 10 digits.');
    if (mobile && mobiles.has(mobile)) return error(`This mobile number is already used for ${mobiles.get(mobile)}.`);
    if (!ROLES[keyOf(row.type)]) return error('Type must be Customer, Vendor or Both.');
    const { group, ledger, vendor, shown, message } = await ledgerOf(row);
    if (message) return error(message);
    const roles = !text(row.type) && vendor ? ROLES.vendor : ROLES[keyOf(row.type)];
    if (mobile) mobiles.set(mobile, name);
    return {
      report: report(row, name, 'new', shown ? `Under ${shown}` : ''), amount, side,
      doc: {
        Customer_uuid: uuid(), Customer_name: name, ...(mobile ? { Mobile_number: mobile } : {}), Email: text(row.email),
        Customer_group: group, Ledger_group_uuid: ledger, PartyRoles: roles,
        Opening_balance: amount, Opening_balance_type: side || 'debit',
      },
    };
  };
  const out = [];
  for (const row of rows) out.push(await read(row));
  return out;
}

async function saveCustomer(entry, { openingDate, createdBy }) {
  const { doc, old, amount, side } = entry;
  const customer = doc || old;
  const created = doc && await Customers.create({ ...doc, Opening_balance_date: amount ? openingDate : null });
  if (!amount) return;
  try {
    await postCustomerOpeningBalance({
      customerUuid: customer.Customer_uuid, customerName: customer.Customer_name, amount, side, date: openingDate, createdBy,
    });
  } catch (error) {
    // Never leave a customer whose balance is missing from the accounts.
    if (created) await Customers.deleteOne({ _id: created._id });
    throw error;
  }
  if (old) {
    await Customers.updateOne({ _id: old._id }, { $set: { Opening_balance: amount, Opening_balance_type: side, Opening_balance_date: openingDate } });
  }
}

async function readItems(rows, groups, itemsByName) {
  const seen = new Set();
  return rows.map((row) => {
    const name = text(row.name);
    const error = (message) => ({ report: report(row, name, 'error', message) });
    if (!name) return error('Item name is empty.');
    if (seen.has(keyOf(name))) return error('This item is in the sheet twice.');
    seen.add(keyOf(name));
    if (itemsByName.has(keyOf(name))) return { report: report(row, name, 'skip', 'Already in the MIS.') };
    if (!text(row.group)) return error('Item group is empty.');
    const type = ITEM_TYPES[keyOf(row.type)];
    if (type === undefined) return error('Type must be Finished, Service, Raw Material or Consumable.');
    const group = groups.name(row.group);
    const doc = {
      Item_uuid: uuid(), Item_name: name, Item_group: group, unit: text(row.unit) || 'Nos', description: text(row.description),
      itemType: type || groups.get(group)?.defaultItemType || 'finished_item', stockTracked: Boolean(groups.get(group)?.stockTrackedDefault),
    };
    itemsByName.set(keyOf(name), doc);
    return { report: report(row, name, 'new'), doc };
  });
}

/** One price list from all the rows of an item, or the row that is wrong. */
function readPrice(rows, name) {
  const wrong = (row, message) => ({ row, message });
  const pricingType = PRICED_BY[keyOf(rows[0].pricedBy)];
  const gstPercent = number(rows.find((row) => text(row.gst))?.gst);
  const lines = [];
  for (const row of rows) {
    if (!PRICED_BY[keyOf(row.pricedBy)]) return wrong(row, 'Priced By must be Piece, Sq Ft or Quantity.');
    if (text(row.pricedBy) && PRICED_BY[keyOf(row.pricedBy)] !== pricingType) return wrong(row, 'All rows of one item must have the same Priced By.');
    const line = { row, rate: number(row.rate), from: number(row.from), to: number(row.to), fixed: number(row.fixed), minSqft: number(row.minSqft) };
    if (![line.rate, line.from, line.to, line.fixed, line.minSqft].every(isAmount)) return wrong(row, 'Prices and quantities must be numbers.');
    if (!line.rate && !(pricingType === 'slab' && line.fixed)) return wrong(row, 'Rate is empty.');
    lines.push(line);
  }
  if (!isAmount(gstPercent) || gstPercent > 100) return wrong(rows[0], 'GST % must be between 0 and 100.');
  const base = { itemName: name, pricingType, gstPercent };
  if (pricingType !== 'slab') {
    if (lines.length > 1) return wrong(lines[1].row, 'This item is in the sheet twice. For different quantities write Quantity in Priced By.');
    const [line] = lines;
    return { price: pricingType === 'per_sqft'
      ? { ...base, unit: 'Sq Ft', ratePerSqft: line.rate, minBillingSqft: line.minSqft }
      : { ...base, ratePerPiece: line.rate, minQty: line.from || 1 } };
  }
  lines.sort((a, b) => a.from - b.from);
  for (const [i, line] of lines.entries()) {
    if (!line.from) return wrong(line.row, 'From Qty is empty.');
    if (line.to && line.to < line.from) return wrong(line.row, 'To Qty is smaller than From Qty.');
    if (i && (!lines[i - 1].to || line.from <= lines[i - 1].to)) return wrong(line.row, 'This quantity overlaps another row of the same item. Only the largest quantity may have an empty To Qty.');
  }
  return { price: {
    ...base, minQty: lines[0].from,
    slabs: lines.map((line) => ({ minQty: line.from, maxQty: line.to, ratePerPiece: line.rate, flatPrice: line.fixed })),
  } };
}

async function readPrices(rows, itemsByName) {
  if (!rows.length) return [];
  const cards = await RateCard.find({}).select('itemName itemUuid').lean();
  const priced = new Set(cards.flatMap((card) => [keyOf(card.itemName), card.itemUuid]).filter(Boolean));
  const byItem = new Map();
  for (const row of rows) {
    const key = keyOf(row.name);
    byItem.set(key, [...(byItem.get(key) || []), row]);
  }
  return [...byItem].map(([key, itemRows]) => {
    const item = itemsByName.get(key);
    const name = item?.Item_name || text(itemRows[0].name);
    const as = (status, message, row = itemRows[0]) => ({ report: report(row, name, status, message) });
    if (!key) return as('error', 'Item name is empty.');
    if (WEDDING_CARD_NAME.test(name)) return as('error', 'Wedding cards have their own prices in the Rate Calculator.');
    if (!item) return as('error', 'This item is not in the Items sheet or in the MIS. Check the spelling.');
    if (priced.has(key) || priced.has(item.Item_uuid)) return as('skip', 'Already has a price; change it in Rate Card Master.');
    const { price, row, message } = readPrice(itemRows, name);
    if (!price) return as('error', message, row);
    return { ...as('new', itemRows.length > 1 ? `${itemRows.length} quantity prices` : ''), item, price };
  });
}

async function excelUpload({ customers = [], items = [], prices = [], orders = [], openingDate, save = false, createdBy = 'system' }) {
  const [customerGroups, itemGroups, existingItems] = await Promise.all([
    groupsFor(Customergroup), groupsFor(Itemgroup, 'Item_group_uuid defaultItemType stockTrackedDefault'),
    items.length || prices.length ? Items.find({}).select('Item_uuid Item_name Item_group unit').lean() : [],
  ]);
  const itemsByName = new Map(existingItems.map((item) => [keyOf(item.Item_name), item]));
  const read = {
    customers: await readCustomers(customers, customerGroups),
    items: await readItems(items, itemGroups, itemsByName),
    prices: await readPrices(prices, itemsByName),
    orders: await readOrders(orders, mobileOf),
  };
  const newGroups = { customers: [...customerGroups.missing.values()], items: [...itemGroups.missing.values()] };

  if (save) {
    for (const name of newGroups.customers) await Customergroup.create({ Customer_group: name, Customer_group_uuid: uuid() });
    for (const name of newGroups.items) await Itemgroup.create({ Item_group: name, Item_group_uuid: uuid() });
    const saveAll = async (entries, what, saveOne) => {
      for (const entry of entries.filter(({ report: { status } }) => status === 'new')) {
        try {
          await saveOne(entry);
          entry.report.status = 'saved';
          if (entry.old) entry.report.message = 'Opening balance added.';
        } catch (error) {
          Object.assign(entry.report, { status: 'error', message: reasonOf(error, what) });
        }
      }
    };
    await saveAll(read.customers, 'customer', (entry) => saveCustomer(entry, { openingDate, createdBy }));
    await saveAll(read.items, 'item', async (entry) => {
      await Items.create(entry.doc);
      entry.stored = true;
    });
    const failed = new Set(read.items.filter((entry) => entry.doc && !entry.stored).map((entry) => entry.doc.Item_uuid));
    const groupIds = new Map((await Itemgroup.find({}).select('Item_group Item_group_uuid').lean()).map((g) => [g.Item_group, g.Item_group_uuid]));
    await saveAll(read.prices, 'price', async ({ item, price }) => {
      if (failed.has(item.Item_uuid)) throw new Error('its item was not saved');
      await RateCard.create({
        unit: item.unit || 'Nos', ...price, rateCard_uuid: uuid(), itemUuid: item.Item_uuid,
        category: item.Item_group || '', itemGroupUuid: groupIds.get(item.Item_group) || '',
      });
    });
  }
  if (save) {
    for (const entry of read.orders.filter(({ report: { status } }) => status === 'new')) {
      try {
        entry.report.message = await saveOrder(entry, { createdBy });
        entry.report.status = 'saved';
      } catch (error) {
        Object.assign(entry.report, { status: 'error', message: reasonOf(error, 'order') });
      }
    }
  }
  const reports = (entries) => entries.map((entry) => entry.report);
  return { newGroups, customers: reports(read.customers), items: reports(read.items), prices: reports(read.prices), orders: reports(read.orders) };
}

module.exports = { excelUpload, mobileOf, MAX_ROWS };
