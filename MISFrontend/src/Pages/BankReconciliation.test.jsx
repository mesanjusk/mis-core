import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock('../apiClient', () => ({ default: api }));
vi.mock('../services/ledgerService', () => ({ fetchLedgers: vi.fn(async () => [{ Customer_name: 'Asha Patil' }]) }));
import BankReconciliation from './BankReconciliation';

const entry = (over) => ({ entry_uuid: 'e1', txn_date: '2027-01-01', description: 'UPI/CR/1/ASHA PAT', credit: 500, debit: 0, direction: 'in', match_status: 'unmatched', entry_status: 'pending', account_assigned: '', ...over });
const stmt = { statement_uuid: 's1', account_name: 'Main', ledger_account_uuid: 'b1', ledger_account_name: 'Main Bank', balance_check: { status: 'ok', closing_balance: 1500 }, entries: [
  entry({ account_assigned: 'Asha Patil' }),
  entry({ entry_uuid: 'e2', account_assigned: 'Ravi', auto_suggested: true, suggestion_source: 'Used 2 times before', credit: 70 }),
  entry({ entry_uuid: 'e3', credit: 30 }),
] };
const open = (path) => render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/accounts/bank-reconciliation/:uuid?" element={<BankReconciliation />} /></Routes></MemoryRouter>);
beforeEach(() => {
  api.post.mockReset(); api.get.mockReset().mockResolvedValue({ data: { result: [] } });
});

test('a statement that does not add up says where, and is saved only when told to', async () => {
  api.post.mockRejectedValueOnce({ response: { data: { code: 'STATEMENT_CHECK', message: 'This statement does not add up, so nothing was saved yet.', check: { rows: 2, breaks: [{ date: '2027-01-03', description: 'PAPER', amount: 700, difference: -200 }], unread: ['2 Jan 2027 TORN LINE'] } } } });
  open('/accounts/bank-reconciliation');
  fireEvent.change(await screen.findByPlaceholderText(/Txn Date/), { target: { value: 'text' } });
  fireEvent.click(screen.getByRole('button', { name: 'Read and match' }));
  expect(await screen.findByText(/At 03 Jan 2027, ₹700 \(PAPER\): the balance is ₹200 less/)).toBeTruthy();
  expect(screen.getByText('2 Jan 2027 TORN LINE')).toBeTruthy();
  api.post.mockResolvedValue({ data: { result: stmt, summary: { total: 2, known: 5, already_entered: 0, suggested: 1 } } });
  fireEvent.click(screen.getByRole('button', { name: 'Save anyway' }));
  expect(await screen.findByText('2 new rows saved, 5 uploaded before and left out, 1 with a suggested account.')).toBeTruthy();
  expect(api.post.mock.calls[1][1]).toMatchObject({ csv_text: 'text', accept_problems: true });
});

test('ready rows are posted together; a suggestion is ticked by hand; a refusal is shown', async () => {
  api.post.mockResolvedValue({ data: { result: stmt } });
  open('/accounts/bank-reconciliation/s1');
  fireEvent.click(await screen.findByRole('button', { name: 'Check and post' }));
  expect(screen.getByLabelText('Asha Patil ₹500').checked).toBe(true);
  expect(screen.getByLabelText('Ravi ₹70').checked).toBe(false);
  fireEvent.click(screen.getByLabelText('Ravi ₹70'));
  const before = api.post.mock.calls.length;
  api.post.mockResolvedValueOnce({ data: { result: stmt } }).mockRejectedValueOnce({ response: { data: { message: 'Two ledgers have this name.' } } });
  fireEvent.click(screen.getByRole('button', { name: 'Post 2 rows' }));
  expect(await screen.findByText(/1 of 2 rows are in the ledger now/)).toBeTruthy();
  expect(screen.getByText(/Ravi: Two ledgers have this name/)).toBeTruthy();
  await waitFor(() => expect(api.post.mock.calls.slice(before).map((c) => c[0])).toEqual(['/api/bank-statement/s1/entry/e1/confirm', '/api/bank-statement/s1/entry/e2/confirm']));
});
