import * as XLSX from 'xlsx';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import axios from '../apiClient';
import { buildTemplate } from '../utils/excelUpload';
import ExcelUpload from './ExcelUpload';

vi.mock('../apiClient', () => ({ default: { post: vi.fn() } }));

it('checks the file first and saves only after the button is pressed', async () => {
  const book = buildTemplate();
  XLSX.utils.sheet_add_aoa(book.Sheets.Items, [['Mug', 'Gifts'], ['', 'Gifts']], { origin: 'A2' });
  const file = new File([XLSX.write(book, { type: 'array', bookType: 'xlsx' })], 'a.xlsx');
  if (!file.arrayBuffer) file.arrayBuffer = async () => XLSX.write(book, { type: 'array', bookType: 'xlsx' });
  const answer = (status) => ({ data: { result: {
    newGroups: { customers: [], items: ['Gifts'] }, customers: [], prices: [],
    items: [{ row: 2, name: 'Mug', status, message: '' }, ...(status === 'new' ? [{ row: 3, name: '', status: 'error', message: 'Item name is empty.' }] : [])],
  } } });
  axios.post.mockResolvedValueOnce(answer('new')).mockResolvedValueOnce(answer('saved'));

  render(<ExcelUpload />);
  fireEvent.change(screen.getByLabelText('Excel file'), { target: { files: [file] } });
  await waitFor(() => expect(screen.getByText('Item name is empty.')).toBeTruthy());
  expect(screen.getByText(/New groups will be made: Gifts/)).toBeTruthy();
  expect(axios.post).toHaveBeenCalledTimes(1);
  expect(axios.post.mock.calls[0][1].save).toBeUndefined();

  fireEvent.click(screen.getByText(/Save 1 rows/));
  await waitFor(() => expect(screen.getByText(/1 rows saved\. 1 rows were not saved/)).toBeTruthy());
  expect(axios.post.mock.calls[1][1]).toMatchObject({ save: true, openingDate: '2027-01-01', items: [{ row: 2, name: 'Mug' }] });
});

it('sends orders a few at a time, and warns while the MIS is in test mode', async () => {
  const book = buildTemplate();
  XLSX.utils.sheet_add_aoa(book.Sheets.Orders, [1, 2, 3, 4].map((n) => ['Order', n, 'City School', '', `Work ${n}`]), { origin: 'A2' });
  const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsx' });
  const file = new File([bytes], 'o.xlsx');
  file.arrayBuffer = async () => bytes;
  axios.post.mockReset().mockImplementation(async (_url, body) => ({ data: { result: { testing: true, newGroups: { customers: [], items: [] }, customers: [], items: [], prices: [], orders: body.orders.map((o) => ({ row: o.row, name: o.name, status: body.save ? 'saved' : 'new', message: '' })) } } }));
  render(<ExcelUpload />);
  fireEvent.change(screen.getByLabelText('Excel file'), { target: { files: [file] } });
  expect(await screen.findByText(/still in test mode/)).toBeTruthy();
  fireEvent.click(screen.getByText(/Save 4 rows/));
  expect(await screen.findByText(/4 rows saved/)).toBeTruthy();
  expect(axios.post.mock.calls.slice(1).map(([, body]) => body.orders.length)).toEqual([3, 1]);
});

it('shows the old customers first and brings them only when asked', async () => {
  axios.post.mockReset().mockImplementation(async (_url, { save }) => ({ data: { result: { vendors: 0, newGroups: [], rows: [{ name: 'Ravi Binder', kind: 'supplier', group: 'Sundry Creditors', status: save ? 'saved' : 'new', message: '' }] } } }));
  render(<ExcelUpload />);
  fireEvent.click(screen.getByRole('button', { name: 'Show the old customers' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Bring 1 into this MIS' }));
  await waitFor(() => expect(axios.post).toHaveBeenLastCalledWith('/api/excel-upload/old-customers', { save: true }, expect.anything()));
  expect(await screen.findByText('1 saved')).toBeTruthy();
});
