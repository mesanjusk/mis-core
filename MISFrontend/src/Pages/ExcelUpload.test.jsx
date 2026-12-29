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
