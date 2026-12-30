// Add-ons on an order become work with a vendor: SK Digital in house, or the vendor group.
require('../helpers/mongoSetup');
const Orders = require('../../src/repositories/order');
const Items = require('../../src/repositories/items');
const ItemOption = require('../../src/repositories/itemOption');
const VendorMaster = require('../../src/repositories/vendorMaster');
const { buildAddonWorkRows, updateServiceWork } = require('../../src/services/addonWorkService');
const { ensureInHouseVendor } = require('../../src/services/inHouseVendorService');
const { createOrder } = require('../../src/services/orderCreateService');

const VC = { Item: 'Visiting Card', Item_uuid: 'vc', Item_group: 'Cards', Quantity: 500 };
const option = (optionUuid, name, choices, more = {}) => ({ optionUuid, name, status: 'active', scope: 'all', selection: 'one', groupNames: [], itemUuids: [], excludeItemUuids: [], choices, ...more });
const vendor = (Vendor_uuid, Vendor_name, Vendor_groups = []) => VendorMaster.create({ Vendor_uuid, Vendor_name, Vendor_groups });

beforeEach(async () => {
  await VendorMaster.init();
  await ItemOption.collection.insertMany([
    option('lam', 'Lamination', [{ choiceUuid: 'no', label: 'Without', isDefault: true, active: true }, { choiceUuid: 'matte', label: 'Matte', priceType: 'per_piece', amount: 2, active: true,
      production: { executionMode: 'vendor', vendorGroup: 'Lamination', vendorUuid: '', costType: 'per_piece', costAmount: 1.2 } }]),
    option('des', 'Design', [{ choiceUuid: 'new', label: 'New design', isDefault: true, active: true, production: { executionMode: 'in_house', costType: 'flat', costAmount: 100 } }]),
    option('frame', 'Frame', [{ choiceUuid: 'wood', label: 'Wooden', priceType: 'per_running_ft', amount: 20, active: true, production: { executionMode: 'vendor', vendorUuid: 'v-asha', costType: 'per_running_ft', costAmount: 12 } }], { scope: 'item', itemUuids: ['flex'] }),
  ]);
});

test('SK Digital is added once, and one that staff made is used as it is', async () => {
  const made = await Promise.all([ensureInHouseVendor(), ensureInHouseVendor(), ensureInHouseVendor()]);
  expect(new Set(made.map((v) => v.Vendor_uuid)).size).toBe(1);
  expect(await VendorMaster.find({}).lean()).toMatchObject([{ Vendor_name: 'SK Digital', In_house: true }]);
  await VendorMaster.deleteMany({});
  await vendor('mine', 'Sk Digital');
  expect(await ensureInHouseVendor()).toMatchObject({ Vendor_uuid: 'mine', In_house: true });
  expect(await VendorMaster.countDocuments()).toBe(1);
});

test('the only vendor of the group gets the work; with two, staff choose; a default add-on counts', async () => {
  await vendor('v-ravi', 'Ravi', ['lamination']);
  const line = { ...VC, priceChoice: { addons: { lam: 'matte' } } };
  const rows = await buildAddonWorkRows([line]);
  expect(rows.map((r) => [r.itemName, r.assignedVendorName, r.requiredQty, r.unit, r.estimatedCost, r.status])).toEqual([
    ['Lamination: Matte', 'Ravi', 500, 'Nos', 1.2, 'assigned'], ['Design: New design', 'SK Digital', 1, 'Job', 100, 'assigned']]);
  await vendor('v-two', 'Second', ['Lamination']);
  expect((await buildAddonWorkRows([line]))[0]).toMatchObject({ assignedVendorName: null, vendorGroup: 'Lamination', status: 'pending', assignLater: true });
});

test('size costs use the size of the line, and lines without picks give no work', async () => {
  await vendor('v-asha', 'Asha');
  const rows = await buildAddonWorkRows([{ Item: 'Flex', Item_uuid: 'flex', Quantity: 2, priceChoice: { width: 6, height: 3, addons: { frame: 'wood', des: 'new' } } }, VC]);
  expect(rows.find((r) => r.itemName === 'Frame: Wooden')).toMatchObject({ assignedVendorName: 'Asha', requiredQty: 2, estimatedCost: 216 });
  expect(rows).toHaveLength(2);
});

test("a wedding card's own services are in-house work, including design", async () => {
  await ItemOption.deleteMany({});
  const rows = await buildAddonWorkRows([{ Item: 'Wedding Card SK (M) 501', Item_uuid: 'wed', Quantity: 100, priceChoice: { card: 'M:501', services: ['design', 'printing'] } }]);
  expect(rows.map((r) => [r.addonKey, r.assignedVendorName])).toEqual([['card:design', 'SK Digital'], ['card:printing', 'SK Digital']]);
});

test('on a saved order staff change the vendor and mark it done, and editing the order keeps both', async () => {
  await Items.collection.insertOne({ Item_uuid: 'vc', Item_name: 'Visiting Card', Item_group: 'Cards', itemType: 'finished_item' });
  await vendor('v-ravi', 'Ravi', ['Lamination']);
  await vendor('v-two', 'Second', ['Lamination']);
  const { status, data } = await createOrder({ Customer_uuid: 'c1', orderMode: 'items', Items: [{ Item: 'Visiting Card', Quantity: 500, Rate: 4, Amount: 2000, priceChoice: { baseRate: 2, addons: { lam: 'matte' } } }] }, { admin: true, user: 'Tester' });
  expect(status).toBe(200);
  const orderId = data.result.Order_uuid;
  const row = data.result.workRows.find((r) => r.itemName === 'Lamination: Matte');
  await expect(updateServiceWork({ orderId, workRowId: row.workRowId, done: true })).rejects.toMatchObject({ statusCode: 400 });
  await expect(updateServiceWork({ orderId, workRowId: row.workRowId, vendorUuid: 'ghost' })).rejects.toMatchObject({ statusCode: 400 });
  await updateServiceWork({ orderId, workRowId: row.workRowId, vendorUuid: 'v-two' });
  await updateServiceWork({ orderId, workRowId: row.workRowId, done: true });
  const saved = await Orders.findOne({ Order_uuid: orderId });
  const again = await buildAddonWorkRows(saved.Items.map((i) => i.toObject()), { previous: saved.workRows });
  expect(again.find((r) => r.itemName === 'Lamination: Matte')).toMatchObject({ workRowId: row.workRowId, assignedVendorName: 'Second', status: 'done' });
});
