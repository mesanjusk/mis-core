import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../apiClient', () => ({ default: api }));
import DiaryUpload from './DiaryUpload';
import { likelyRows, newRow, pageCheck, pageFromCsv } from '../utils/diaryRows';

const read = { date: '2026-12-30', opening_balance: 100, closing_balance: 450, rows: [
  { party: 'Asha Patil', amount: '500', direction: 'in', book: 'cash', mode: 'cash' },
  { party: 'Tea', amount: '150', direction: 'in', book: 'cash', mode: 'cash', unsure: true },
  { party: 'Paper', amount: '9?', direction: 'out', book: 'bank', mode: 'upi', unsure: true },
] };
beforeEach(() => {
  api.get.mockReset().mockResolvedValue({ data: { result: { existing: null, previous: { date: '2026-12-29', closing_balance: 120 } } } });
  api.post.mockReset();
  URL.createObjectURL = vi.fn(() => 'blob:page');
  URL.revokeObjectURL = vi.fn();
});

test('the photo is read, compared with the cash, corrected, and only then saved', async () => {
  api.post.mockResolvedValueOnce({ data: { result: read } });
  render(<MemoryRouter><DiaryUpload /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Take photo'), { target: { files: [new File(['x'], 'p.jpg', { type: 'image/jpeg' })] } });
  fireEvent.click(await screen.findByRole('button', { name: 'Read the page' }));
  const tea = await screen.findByRole('group', { name: 'Entry 2' });
  expect(screen.getByAltText('Page 1 of the day book')).toBeTruthy();
  expect(screen.getByText(/The cash does not agree: ₹300 less/)).toBeTruthy();
  expect(screen.getByText(/Look first at Tea/)).toBeTruthy();
  expect(await screen.findByText(/closed with ₹120, but this page opens with ₹100/)).toBeTruthy();
  const saveButton = () => screen.getByRole('button', { name: /^Save 3 entries/ });
  expect(saveButton().disabled).toBe(true);

  fireEvent.click(within(tea).getByRole('button', { name: 'Paid' }));
  expect(screen.getByText('The cash agrees with the closing balance.')).toBeTruthy();
  fireEvent.change(within(screen.getByRole('group', { name: 'Entry 3' })).getByLabelText('Amount'), { target: { value: '90' } });
  api.post.mockRejectedValueOnce({ response: { data: { code: 'DAY_EXISTS', message: 'This day already has a draft with 2 entries.' } } });
  fireEvent.click(saveButton());
  api.post.mockResolvedValueOnce({ data: { result: { diary_uuid: 'd1' } } });
  fireEvent.click(await screen.findByRole('button', { name: 'Add to it' }));
  await waitFor(() => expect(api.post).toHaveBeenCalledTimes(3));
  expect(api.post.mock.calls[2][1]).toMatchObject({ date: '2026-12-30', opening_balance: 100, closing_balance: 450, existing: 'add',
    rows: [{ party: 'Asha Patil' }, { party: 'Tea', direction: 'out' }, { party: 'Paper', amount: '90', book: 'bank' }] });
});

test('a CSV keeps commas in quotes, and refuses a line that shifted', () => {
  const head = 'date,time,party,amount,direction,book\n';
  expect(pageFromCsv(`${head}2027-01-01,OB,,305,in,cash\n2027-01-01,8,"Asha, Main","3,000",in,cash`))
    .toMatchObject({ opening_balance: '305', rows: [{ party: 'Asha, Main', amount: '3,000', direction: 'in' }] });
  expect(pageFromCsv(`${head}2027-01-01,8,Asha,3,000,in,cash`).error).toMatch(/too many commas/);
});

test('the check counts paise exactly and leaves bank entries out of the cash', () => {
  const rows = [newRow({ party: 'A', amount: '0.10', direction: 'in' }), newRow({ party: 'B', amount: '0.20', direction: 'in' }), newRow({ party: 'C', amount: '50', direction: 'in', book: 'bank' }), newRow()];
  expect(pageCheck({ rows, opening: '0', closing: '0.3' })).toMatchObject({ count: 3, incomplete: 0, known: true, difference: 0, bankIn: 50 });
  expect(likelyRows(rows, 0)).toEqual([]);
});
