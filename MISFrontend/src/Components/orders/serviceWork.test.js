import { expect, it } from 'vitest';
import { vendorChoices } from './serviceWork';

it('offers the vendors of the group first, then in house, never inactive ones or customers', () => {
  const vendors = [
    { Vendor_uuid: 'a', Vendor_name: 'Asha', Vendor_groups: ['Framing'] },
    { Vendor_uuid: 'r', Vendor_name: 'Ravi', Vendor_groups: ['lamination '] },
    { Vendor_uuid: 'sk', Vendor_name: 'SK Digital', In_house: true },
    { Vendor_uuid: 'old', Vendor_name: 'Old', Active: false },
    { Vendor_uuid: 'c', Vendor_name: 'Customer', source: 'customer' },
  ];
  const ids = (list) => list.map((v) => v.Vendor_uuid);
  const some = vendorChoices({ vendorGroup: 'Lamination' }, vendors);
  expect([ids(some.group), ids(some.others)]).toEqual([['r'], ['sk', 'a']]);
  expect(ids(vendorChoices({ vendorGroup: '' }, vendors).group)).toEqual([]);
});
