import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import toast from 'react-hot-toast';
import api from '../apiClient.js';
import LedgerGroups from './LedgerGroups';

vi.mock('../apiClient.js', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('xlsx', () => ({ utils: { book_new: vi.fn(() => ({})), json_to_sheet: vi.fn(), book_append_sheet: vi.fn() }, writeFile: vi.fn() }));
const auth = vi.hoisted(() => ({ value: {} }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth.value }));

const asset = { account_nature: 'ASSET', normal_balance: 'DEBIT', financial_statement: 'BALANCE_SHEET', reporting_section: 'CURRENT_ASSETS', affects_gross_profit: false };
const make = (id, name, path, parent, more = {}) => ({
  id, group_code: id, group_name: name, path, parent_group_id: parent, parent_group_name: parent ? 'x' : null, alias: '', description: '', is_active: true, is_system_defined: true,
  classification_mode: 'INHERIT', child_count: 0, ledger_count: 0, children: [], ...asset, ...more,
});
const custom = make('2010-01', 'HDFC Accounts', 'Current Assets > Bank Accounts > HDFC Accounts', '2010', { is_system_defined: false, ledger_count: 2 });
const bank = make('2010', 'Bank Accounts', 'Current Assets > Bank Accounts', '1010', { children: [custom], child_count: 1 });
const old = make('2099', 'Old Things', 'Current Assets > Old Things', '1010', { is_system_defined: false, is_active: false });
const tree = [make('1010', 'Current Assets', 'Current Assets', null, { children: [bank, old], child_count: 2 }), make('1130', 'Sales Accounts', 'Sales Accounts', null, { account_nature: 'INCOME', normal_balance: 'CREDIT', financial_statement: 'PROFIT_AND_LOSS', reporting_section: 'SALES', affects_gross_profit: true })];
const all = { canCreateLedgerGroups: true, canEditLedgerGroups: true, canDeleteLedgerGroups: true, canChangeLedgerGroupStatus: true };

beforeEach(() => {
  vi.clearAllMocks();
  auth.value = { permissions: all, isAdmin: false, isSuperAdmin: false };
  api.get.mockImplementation(async (url) => ({ data: url.endsWith('/tree') ? { result: tree } : url.endsWith('/ledger-mapping')
    ? { result: { summary: { mapped: 0, ambiguous: 1, conflict: 0, unmapped: 0 }, rows: [{ ledger_id: 'l1', ledger_name: 'Old Bank', ledger_kind: 'account', account_type: 'Asset', old_group: 'Banks', status: 'ambiguous', reason: 'Two groups fit', suggestions: [{ id: '2010', path: bank.path }] }] } }
    : { result: [custom], pagination: { page: 1, limit: 50, total: 1, pages: 1 } } }));
  for (const m of ['post', 'put', 'patch', 'delete']) api[m].mockResolvedValue({ data: { success: true, result: {} } });
});
const pickAction = async (group, action) => {
  fireEvent.click(screen.getByLabelText(`Actions for ${group}`));
  fireEvent.click(await screen.findByRole('menuitem', { name: action }));
};
const expand = async () => fireEvent.click(await screen.findByRole('button', { name: 'Expand all' }));
const ready = () => screen.findByText('Current Assets');

it('opens, closes and searches the tree', async () => {
  render(<LedgerGroups />);
  await ready();
  expect(screen.queryByText('Bank Accounts')).toBeNull();
  fireEvent.click(screen.getByLabelText('Open Current Assets'));
  expect(screen.getByText('Bank Accounts')).toBeInTheDocument();
  expect(screen.queryByText('HDFC Accounts')).toBeNull();
  await expand();
  expect(screen.getByText('HDFC Accounts')).toBeInTheDocument();
  expect(screen.getByText(/2 ledgers/)).toBeInTheDocument();
  expect(screen.getByText('Inactive')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
  expect(screen.queryByText('Bank Accounts')).toBeNull();
  fireEvent.change(screen.getByLabelText(/Search name/), { target: { value: 'hdfc' } });
  expect(screen.getByText('HDFC Accounts')).toBeInTheDocument();
  expect(screen.getByText('Bank Accounts')).toBeInTheDocument();
  expect(screen.queryByText('Sales Accounts')).toBeNull();
});

it('adds a subgroup below the chosen group and shows what it inherits', async () => {
  render(<LedgerGroups />);
  await ready();
  fireEvent.click(screen.getByLabelText('Add subgroup to Sales Accounts'));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('combobox', { name: /Under Group/ })).toHaveValue('Sales Accounts');
  expect(within(dialog).getByText('Income')).toBeInTheDocument();
  expect(within(dialog).getByText('Profit & Loss')).toBeInTheDocument();
  const save = within(dialog).getByRole('button', { name: 'Add group' });
  expect(save).toBeDisabled();
  fireEvent.change(within(dialog).getByRole('textbox', { name: /Group Name/ }), { target: { value: 'Online Sales' } });
  fireEvent.click(save);
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/ledger-groups', { group_name: 'Online Sales', alias: '', parent_group_id: '1130', classification_mode: 'INHERIT', description: '', is_active: true }));
});

it('does not offer the group itself, the groups below it or inactive ones as parent', async () => {
  render(<LedgerGroups />);
  await ready(); await expand();
  await pickAction('HDFC Accounts', 'Edit');
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: /Under Group/ }));
  fireEvent.change(screen.getByRole('combobox', { name: /Under Group/ }), { target: { value: '' } });
  const disabled = (await screen.findAllByRole('option')).filter((o) => o.getAttribute('aria-disabled') === 'true').map((o) => o.textContent.replace('› ', ''));
  expect(disabled).toEqual(['HDFC Accounts', 'Old Things (inactive)']);
});

it('keeps the fields of a system group shut and sends only the change', async () => {
  render(<LedgerGroups />);
  await ready(); await expand();
  await pickAction('Bank Accounts', 'Edit');
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('textbox', { name: /Group Name/ })).toBeDisabled();
  expect(within(dialog).getByRole('combobox', { name: /Under Group/ })).toBeDisabled();
  fireEvent.change(within(dialog).getByRole('textbox', { name: /Alias/ }), { target: { value: 'Banks' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/ledger-groups/2010', { alias: 'Banks' }));
});

it('deletes and deactivates after asking, and shows why it was refused', async () => {
  render(<LedgerGroups />);
  await ready(); await expand();
  api.delete.mockRejectedValueOnce({ response: { status: 409, data: { message: 'It has 2 ledgers.' } } });
  await pickAction('HDFC Accounts', 'Delete');
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('It has 2 ledgers.'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await pickAction('HDFC Accounts', 'Deactivate');
  fireEvent.click(await screen.findByRole('button', { name: 'Deactivate' }));
  await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/ledger-groups/2010-01/status', { is_active: false }));
});

it('says nothing more when a change waits for approval', async () => {
  render(<LedgerGroups />);
  await ready(); await expand();
  api.delete.mockRejectedValueOnce({ response: { status: 202, data: { pendingApproval: true } } });
  await pickAction('HDFC Accounts', 'Delete');
  fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(api.delete).toHaveBeenCalled());
  expect(toast.error).not.toHaveBeenCalled();
  expect(toast.success).not.toHaveBeenCalled();
});

it('offers only what was granted, also to an office admin', async () => {
  auth.value = { permissions: { canExportData: false }, isAdmin: true, isSuperAdmin: false };
  render(<LedgerGroups />);
  await ready();
  expect(screen.queryByRole('button', { name: 'Add group' })).toBeNull();
  expect(screen.queryByLabelText('Add subgroup to Current Assets')).toBeNull();
  fireEvent.click(screen.getByLabelText('Actions for Current Assets'));
  expect((await screen.findAllByRole('menuitem')).map((m) => m.textContent)).toEqual(['View']);
});

it('lists, filters and exports', async () => {
  render(<LedgerGroups />);
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'List' }));
  expect(await screen.findByRole('cell', { name: 'HDFC Accounts' })).toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Group Type' }));
  fireEvent.click(await screen.findByRole('option', { name: 'Custom' }));
  await waitFor(() => expect(api.get).toHaveBeenLastCalledWith('/api/ledger-groups', { params: { sort_by: 'group_code', sort_order: 'asc', page: 1, limit: 50, origin: 'custom' }, cache: false }));
  fireEvent.click(screen.getByRole('button', { name: 'Export' }));
  expect(XLSX.utils.json_to_sheet.mock.calls[0][0]).toHaveLength(5);
  expect(XLSX.writeFile).toHaveBeenCalledWith({}, 'LedgerGroups.xlsx');
});

it('places an older ledger in the chosen group', async () => {
  render(<LedgerGroups />);
  await ready();
  fireEvent.click(screen.getByRole('button', { name: 'Ledgers without a group' }));
  const box = await screen.findByRole('combobox', { name: 'Group of Old Bank' });
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  fireEvent.mouseDown(box);
  fireEvent.click((await screen.findAllByRole('option'))[0]);
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/api/ledger-groups/ledgers/l1', { ledger_group_id: '2010' }));
});

it('can try again after a failed load', async () => {
  api.get.mockRejectedValueOnce({ response: { data: { message: 'No connection' } } });
  render(<LedgerGroups />);
  expect(await screen.findByText('No connection')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await ready()).toBeInTheDocument();
});
