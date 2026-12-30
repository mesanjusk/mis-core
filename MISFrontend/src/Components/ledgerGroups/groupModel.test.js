import { expect, it } from 'vitest';
import { exportRows, flatten, inherited, selfAndBelow, visibleRows } from './groupModel';

const node = (id, name, parent = null, children = [], more = {}) => ({ id, group_code: id.toUpperCase(), group_name: name, alias: '', parent_group_id: parent, child_count: children.length, children, ...more });
const rows = flatten([
  node('a', 'Current Assets', null, [node('b', 'Bank Accounts', 'a', [node('c', 'HDFC', 'b')]), node('d', 'Cash-in-Hand', 'a')]),
  node('e', 'Sales Accounts', null, [], { alias: 'Turnover' }),
]);
const names = (list) => list.map((r) => r.id).join('');

it('lists the tree in order with its depth, however deep', () => {
  expect(rows.map((r) => `${r.id}${r.depth}`)).toEqual(['a0', 'b1', 'c2', 'd1', 'e0']);
  let deep = node('x5000', 'x');
  for (let i = 4999; i >= 0; i -= 1) deep = node(`x${i}`, 'x', null, [deep]);
  expect(flatten([deep])).toHaveLength(5001);
});

it('shows a group only when everything above it is open', () => {
  expect(names(visibleRows(rows, new Set(), ''))).toBe('ae');
  expect(names(visibleRows(rows, new Set(['b']), ''))).toBe('ae');
  expect(names(visibleRows(rows, new Set(['a', 'b']), ''))).toBe('abcde');
});

it('keeps the groups above a match in a search', () => {
  const found = visibleRows(rows, new Set(), '  hdfc ');
  expect(names(found)).toBe('abc');
  expect(found.filter((r) => r.match).map((r) => r.id)).toEqual(['c']);
  expect(names(visibleRows(rows, new Set(), 'turnover'))).toBe('e');
});

it('knows where a group cannot go', () => {
  expect([...selfAndBelow(rows, 'a')].sort().join('')).toBe('abcd');
});

it('takes the accounting fields from the parent', () => {
  const parent = { account_nature: 'INCOME', normal_balance: 'CREDIT', financial_statement: 'PROFIT_AND_LOSS', reporting_section: 'SALES', affects_gross_profit: true };
  expect(inherited(parent)).toEqual(parent);
  expect(inherited(parent, { classification_mode: 'CONTRA' })).toEqual({ ...parent, normal_balance: 'DEBIT' });
  expect(inherited(null)).toBeNull();
});

it('exports readable words', () => {
  expect(exportRows([{ ...rows[0], account_nature: 'ASSET', is_system_defined: true, is_active: true }])[0]).toMatchObject({ 'Group Code': 'A', 'Account Nature': 'Asset', 'Group Type': 'System', Status: 'Active' });
});
