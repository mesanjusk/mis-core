// The new MIS is given the shop's item groups once; after that staff own them.
require('../helpers/mongoSetup');
const Itemgroup = require('../../src/repositories/itemgroup');
const { AppSetting } = require('../../src/repositories/appSetting');
const { addStarterItemGroups } = require('../../src/services/starterItemGroups');

beforeEach(() => AppSetting.init());

test('adds every group once, with the wedding ones under Wedding', async () => {
  await Promise.all([addStarterItemGroups(), addStarterItemGroups()]);
  const groups = await Itemgroup.find({}).lean();
  expect(groups).toHaveLength(29);
  expect(new Set(groups.map((g) => g.Item_group.toLowerCase())).size).toBe(29);
  const wedding = groups.find((g) => g.Item_group === 'Wedding');
  expect(groups.filter((g) => g.parentGroup_uuid === wedding.Item_group_uuid)).toHaveLength(14);
  expect(groups.find((g) => g.Item_group === 'Wedding Card')).toMatchObject({ parentGroup: 'Wedding', groupType: 'finished_goods' });
});

test('a group staff renamed or deleted is not put back', async () => {
  await addStarterItemGroups();
  await Itemgroup.updateOne({ Item_group: 'Trophy' }, { $set: { Item_group: 'Awards' } });
  await Itemgroup.deleteOne({ Item_group: 'Birthday' });
  expect(await addStarterItemGroups()).toBe(0);
  expect(await Itemgroup.countDocuments({ Item_group: { $in: ['Trophy', 'Birthday'] } })).toBe(0);
});

test('groups staff already made are kept as they are', async () => {
  await Itemgroup.create([{ Item_group: 'wedding', Item_group_uuid: 'mine', groupType: 'general' }, { Item_group: 'TROPHY', Item_group_uuid: 't' }]);
  expect(await addStarterItemGroups()).toBe(27);
  expect(await Itemgroup.countDocuments({ Item_group: /^(wedding|trophy)$/i })).toBe(2);
  expect(await Itemgroup.findOne({ Item_group: 'Tags' }).lean()).toMatchObject({ parentGroup_uuid: 'mine', parentGroup: 'wedding' });
});
