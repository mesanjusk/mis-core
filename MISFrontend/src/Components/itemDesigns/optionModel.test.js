import { describe, expect, it } from 'vitest';
import { PRESETS, emptyOption, fromView, groupNames, optionProblems, priceText, toPayload, vendorsIn, workerMissing } from './optionModel';

describe('option model', () => {
  it('a preset is ready to save once it has products', () => {
    const o = emptyOption(PRESETS[0]);
    expect(optionProblems(o)).toEqual(['Choose at least one product.']);
    expect(optionProblems({ ...o, scope: 'all' })).toEqual([]);
  });

  it('round-trips staff-only production details', () => {
    const v = { optionUuid: 'o', name: 'Frame', scope: 'all', choices: [{ choiceUuid: 'c', label: 'Wooden', priceType: 'per_running_ft', amount: 20,
      production: { executionMode: 'vendor', vendorGroup: 'Framing ', vendorUuid: 'v1', costType: 'per_running_ft', costAmount: 12 } }] };
    const p = toPayload(fromView(v));
    expect(p.choices[0].production).toEqual({ executionMode: 'vendor', serviceItemUuid: '', vendorGroup: 'Framing', vendorUuid: 'v1', costType: 'per_running_ft', costAmount: 12 });
  });

  it('lists each vendor group once and finds its vendors', () => {
    const vendors = [{ name: 'Ravi', groups: ['lamination', 'Foiling'] }, { name: 'Asha', groups: [] }];
    expect(groupNames(vendors, ['Lamination', 'Printing']).filter((g) => /lamination|foiling/i.test(g))).toEqual(['Foiling', 'Lamination']);
    expect(vendorsIn(vendors, 'Lamination').map((v) => v.name)).toEqual(['Ravi']);
    expect(vendorsIn(vendors, '')).toHaveLength(2);
  });

  it('says when nobody is mapped to a paid add-on', () => {
    const o = (executionMode, priceType) => ({ choices: [{ priceType, production: { executionMode } }] });
    expect([workerMissing(o('none', 'flat')), workerMissing(o('in_house', 'flat')), workerMissing(o('none', 'none'))]).toEqual([true, false, false]);
  });

  it('flags duplicate choice names and two defaults', () => {
    const o = { ...emptyOption(PRESETS[0]), scope: 'all' };
    o.choices = [{ ...o.choices[0] }, { ...o.choices[0], choiceUuid: 'x' }];
    expect(optionProblems(o).join(' ')).toMatch(/both called.*Only one choice/);
  });

  it('describes prices plainly', () => {
    expect(priceText({ priceType: 'per_running_ft', amount: 20 })).toBe('+₹20 per running ft');
    expect(priceText({ priceType: 'none' })).toBe('No extra charge');
  });
});
