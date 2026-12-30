import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import toast from 'react-hot-toast';
import api from '../apiClient.js';
import { accountsAsParties } from '../services/ledgerService';
import EditCustomer from '../Reports/editCustomer';
import KeepAliveOutlet from '../Components/KeepAliveOutlet';
import AddCustomer from './addCustomer';

vi.mock('../apiClient.js', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ permissions: { canCreateLedgerGroups: true } }) }));

const group = (id, group_name, path, kind, more = {}) => ({ id, group_code: id, group_name, path, depth: 1, kind, account_nature: 'ASSET', normal_balance: 'DEBIT', financial_statement: 'BALANCE_SHEET', reporting_section: 'CURRENT_ASSETS', affects_gross_profit: false, ...more });
const form = {
  may_add_accounts: true, may_post_opening_balance: true,
  groups: [group('2010', 'Bank Accounts', 'Current Assets > Bank Accounts', 'bank'), group('2060', 'Sundry Debtors', 'Current Assets > Sundry Debtors', 'customer'),
    group('3030', 'Sundry Creditors', 'Current Liabilities > Sundry Creditors', 'supplier', { account_nature: 'LIABILITY', normal_balance: 'CREDIT' }),
    group('14000', 'Indirect Expenses', 'Indirect Expenses', 'account', { account_nature: 'EXPENSE', financial_statement: 'PROFIT_AND_LOSS' })],
  categories: [{ name: 'Customer', purpose: 'regular', ledger_group_id: '2060' }, { name: 'Account Payable', purpose: 'payable', ledger_group_id: '3030' }, { name: 'Bank and Account', purpose: 'bank', ledger_group_id: '' }],
};
const party = { _id: 'p1', Customer_uuid: 'u1', Customer_name: 'City School', Customer_group: 'Customer', Ledger_group_uuid: '', Ledger_group_now: '2060', PartyRoles: ['customer'], Tags: [] };
function Back() {
  const navigate = useNavigate();
  return <><p>back with {useLocation().state?.createdLedger}</p><button onClick={() => navigate('/addCustomer', { state: { returnTo: '/back', groupId: '2010' } })}>bank here</button></>;
}
// As in the app, where a visited page stays open behind the next one.
const open = (state = {}) => render(<MemoryRouter initialEntries={[{ pathname: '/addCustomer', state: { returnTo: '/back', ...state } }]}><Routes><Route element={<KeepAliveOutlet />}><Route path="/addCustomer" element={<AddCustomer />} /><Route path="/back" element={<Back />} /></Route></Routes></MemoryRouter>);
const under = async (name) => {
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: /Under Group/ }));
  fireEvent.click(await screen.findByRole('option', { name }));
};
const type = (name, value) => fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Create ledger' }));

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation(async (url) => ({ data: url === '/api/ledgers/form' ? { result: form } : url.includes('customergroup') ? { success: true, result: [{ Customer_group: 'Customer' }, { Customer_group: 'Account Payable' }] } : { success: true, result: party } }));
  api.post.mockResolvedValue({ data: { result: { id: 'new1', name: 'X', kind: 'customer', opening_balance_posted: true } } });
  api.put.mockResolvedValue({ data: { success: true } });
});

it('starts as a customer under Sundry Debtors and goes back with the new ledger', async () => {
  open();
  await waitFor(() => expect(screen.getByRole('combobox', { name: /Under Group/ })).toHaveValue('Current Assets > Sundry Debtors'));
  type(/^Name/, 'City School'); type(/GSTIN/, '27abcde1234f1z5');
  expect(screen.getByRole('textbox', { name: 'PAN' })).toHaveValue('ABCDE1234F');
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '500' } });
  save();
  expect(await screen.findByText('back with new1')).toBeInTheDocument();
  expect(api.post.mock.calls[0]).toEqual(['/api/ledgers', expect.objectContaining({ Ledger_name: 'City School', Ledger_group_uuid: '2060', PartyRoles: ['customer'], GSTIN: '27ABCDE1234F1Z5', State: 'Maharashtra', Opening_balance: 500, Opening_balance_type: 'debit' })]);
  // Coming again: an empty form, under the group that was asked for.
  fireEvent.click(screen.getByRole('button', { name: 'bank here' }));
  await waitFor(() => expect(screen.getByRole('combobox', { name: /Under Group/ })).toHaveValue('Current Assets > Bank Accounts'));
  expect(screen.getByRole('textbox', { name: /^Name/ })).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Create ledger' })).toBeInTheDocument();
});

it('shows the fields of the group: an expense has no contact or bank details', async () => {
  open();
  await under('Sundry Creditors');
  expect(screen.getByText('Supplier details')).toBeInTheDocument();
  expect(screen.getByText('Bank details')).toBeInTheDocument();
  await under('Indirect Expenses');
  expect(screen.queryByText('Supplier details')).toBeNull();
  expect(screen.queryByText('Bank details')).toBeNull();
  expect(screen.getByText('Profit & Loss')).toBeInTheDocument();
  type(/^Name/, 'Shop Rent'); save();
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/ledgers', { Ledger_name: 'Shop Rent', Ledger_group_uuid: '14000', Alias: '' }));
});

it('opens under the group it was asked for', async () => {
  open({ groupId: '2010' });
  expect(await screen.findByText('Bank details')).toBeInTheDocument();
});

it('shows a taken name at the name, and says when only the balance is missing', async () => {
  api.post.mockRejectedValueOnce({ response: { status: 409, data: { message: 'City School is a ledger already.' } } });
  open();
  await screen.findByText('Customer details');
  type(/^Name/, 'City School'); save();
  expect(await screen.findByText('City School is a ledger already.')).toBeInTheDocument();
  api.post.mockResolvedValueOnce({ data: { result: { id: 'n', name: 'City School', kind: 'customer', opening_balance_posted: false } } });
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '5' } });
  save();
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/not its opening balance/), expect.anything()));
});

it('edits the group of an existing party and sends only what changed', async () => {
  render(<EditCustomer customerId="p1" closeModal={vi.fn()} />);
  const box = await screen.findByRole('combobox', { name: /Under Group/ });
  await waitFor(() => expect(box).toHaveValue('Current Assets > Sundry Debtors'));
  // It follows the customer group until someone chooses.
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /Customer Group/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'Account Payable' }));
  expect(box).toHaveValue('Current Liabilities > Sundry Creditors');
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(api.put).toHaveBeenCalled());
  const body = api.put.mock.calls[0][1];
  expect(body).toMatchObject({ Customer_group: 'Account Payable' });
  for (const f of ['Ledger_group_uuid', 'Bank', 'PAN', 'Address']) expect(body).not.toHaveProperty(f);
});

it('offers other ledgers beside the parties, without those MIS posts to', () => {
  const account = (Account_name, more) => ({ Account_uuid: Account_name, Account_name, Ledger_group_uuid: 'g', ...more });
  expect(accountsAsParties([account('Rent'), account('Sales', { Is_system: true }), account('Gone', { Is_archived: true }), account('city school'), account('Old', { Ledger_group_uuid: '' })], [party]).map((l) => l.Customer_name)).toEqual(['Rent']);
});
