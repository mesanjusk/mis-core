import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import api from '../apiClient.js';
import MasterLists from './MasterLists';

vi.mock('../apiClient.js', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

const list = {
  kind: 'customer-groups', title: 'Customer Groups', one: 'customer group', help: '',
  fields: [{ key: 'purpose', label: 'Used for', type: 'select', required: true, options: [['none', 'Nothing special'], ['bank', 'Our accounts']] }],
  rows: [
    { id: 'a', name: 'Schools', values: { purpose: 'none' }, used: 3, usedText: '3 customers', subs: 0, locked: {} },
    { id: 'b', name: 'Our Banks', values: { purpose: 'bank' }, used: 0, usedText: '', subs: 0, locked: {} },
  ],
};
const open = () => render(<MemoryRouter initialEntries={['/admin/lists/customer-groups']}><Routes><Route path="/admin/lists/:kind" element={<MasterLists />} /></Routes></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: { result: list } });
  api.put.mockResolvedValue({ data: { success: true } });
  api.delete.mockResolvedValue({ data: { success: true } });
});

it('sends only what was changed', async () => {
  open();
  fireEvent.click((await screen.findAllByLabelText('Edit Schools'))[0]);
  fireEvent.change(within(screen.getByRole('dialog')).getByRole('textbox', { name: /Name/ }), { target: { value: 'Colleges' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/masters/customer-groups/a', { name: 'Colleges' }));
});

it('deletes an entry in use only after choosing where its records go', async () => {
  open();
  fireEvent.click((await screen.findAllByLabelText('Delete Schools'))[0]);
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('button', { name: 'Move and delete' })).toBeDisabled();
  fireEvent.mouseDown(within(dialog).getByRole('combobox'));
  fireEvent.click(await screen.findByRole('option', { name: 'Our Banks' }));
  fireEvent.click(screen.getByRole('button', { name: 'Move and delete' }));
  await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/masters/customer-groups/a?moveTo=b'));
});

it('deletes an unused entry straight away', async () => {
  open();
  fireEvent.click((await screen.findAllByLabelText('Delete Our Banks'))[0]);
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/api/masters/customer-groups/b'));
});
