import { expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock('../apiClient', () => ({ default: api }));
vi.mock('./addCustomer', () => ({ default: () => null }));
import DayBook from './DayBook';

const entry = (entry_uuid, party, more) => ({ entry_uuid, party, amount: 600, direction: 'in', book: 'bank', mode: 'bank', entry_status: 'draft', account_assigned: 'Asha', ...more });
const diary = { diary_uuid: 'd1', diary_date: '2027-01-01T00:00:00.000Z', status: 'draft', opening_balance: 0, closing_balance: 0, entries: [entry('a', 'Pritam', { bank_no: 1 }), entry('b', 'Rahul', { bank_no: 2 })] };

test('the two banks of a page are shown apart, and each needs its own account', async () => {
  const replies = { '/api/diary': [], '/api/diary/d1': diary, '/api/diary/banks': { 1: { uuid: 'h', name: 'HDFC' } }, '/api/bank-statement/ledger-accounts': [{ uuid: 'h', name: 'HDFC' }, { uuid: 'i', name: 'ICICI' }] };
  api.get.mockImplementation((url) => Promise.resolve({ data: { result: replies[url] ?? [] } }));
  api.post.mockResolvedValue({ data: { result: { ...diary, status: 'confirmed' } } });
  api.put.mockResolvedValue({ data: { result: diary } });
  render(<MemoryRouter initialEntries={['/day-book/d1']}><Routes><Route path="/day-book/:uuid" element={<DayBook />} /></Routes></MemoryRouter>);
  const first = await screen.findByRole('region', { name: 'Bank 1' });
  expect(within(first).getByText('Pritam')).toBeTruthy();
  expect(within(first).getByText('Bank 1: HDFC')).toBeTruthy();
  const second = screen.getByRole('region', { name: 'Bank 2' });
  expect(within(second).getByText('Rahul')).toBeTruthy();
  fireEvent.click(within(second).getByRole('button', { name: 'To Bank 1' }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/diary/d1/entry/b', { bank_no: 1 }));

  fireEvent.click(screen.getByRole('button', { name: /Confirm All/ }));
  const post = await screen.findByRole('button', { name: /Confirm & Post/ });
  expect(post).toBeDisabled();
  const choose = (name) => { fireEvent.mouseDown(screen.getByRole('combobox', { name: /Account of Bank 2/ })); fireEvent.click(screen.getByRole('option', { name })); };
  choose('HDFC');
  expect(screen.getByText(/two different accounts/)).toBeTruthy();
  expect(post).toBeDisabled();
  choose('ICICI');
  fireEvent.click(post);
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/diary/d1/confirm', expect.objectContaining({ banks: { 1: 'h', 2: 'i' } })));
});
