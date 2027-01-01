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
const open = (kind = 'customer-groups') => render(<MemoryRouter initialEntries={[`/admin/lists/${kind}`]}><Routes><Route path="/admin/lists/:kind" element={<MasterLists />} /></Routes></MemoryRouter>);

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

it('takes the type of a ledger from its group', async () => {
  api.post.mockResolvedValue({ data: { success: true } });
  api.get.mockResolvedValue({ data: { result: {
    kind: 'ledger-accounts', title: 'Ledger Accounts', one: 'ledger account', help: '',
    fields: [
      { key: 'group', label: 'Under group', type: 'select', required: true, options: [['g1', 'Current Assets > Bank Accounts', 'Asset'], ['g2', 'Sales Accounts', 'Income']] },
      { key: 'type', label: 'Type', type: 'select', required: true, derivedFrom: 'group', options: [['Asset', 'Asset'], ['Income', 'Income']] },
    ],
    rows: [{ id: 'old', name: 'Old Ledger', values: { group: '', type: 'Asset' }, used: 0, usedText: '', subs: 0, locked: {} }],
  } } });
  open('ledger-accounts');
  fireEvent.click(await screen.findByRole('button', { name: 'Add' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByRole('textbox', { name: /Name/ }), { target: { value: 'Web sales' } });
  fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: /Under group/ }));
  fireEvent.click(await screen.findByRole('option', { name: 'Sales Accounts' }));
  expect(within(dialog).getByLabelText('Type')).toHaveValue('Income');
  expect(within(dialog).getByLabelText('Type')).toBeDisabled();
  fireEvent.click(within(dialog).getByRole('button', { name: /^(Add|Save)$/ }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/masters/ledger-accounts', { name: 'Web sales', group: 'g2' }));
});

it('lets an older entry without a group be renamed', async () => {
  api.get.mockResolvedValue({ data: { result: { ...list, fields: [{ ...list.fields[0] }], rows: [{ ...list.rows[0], values: { purpose: '' } }] } } });
  open();
  fireEvent.click((await screen.findAllByLabelText('Edit Schools'))[0]);
  fireEvent.change(within(screen.getByRole('dialog')).getByRole('textbox', { name: /Name/ }), { target: { value: 'Colleges' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/api/masters/customer-groups/a', { name: 'Colleges' }));
});

it('chooses who is responsible for a fixed task', async () => {
  api.post.mockResolvedValue({ data: { success: true } });
  api.get.mockResolvedValue({ data: { result: {
    kind: 'fixed-tasks', title: 'Fixed Daily Tasks', one: 'fixed task', help: '',
    fields: [{ key: 'people', label: 'Who is responsible', type: 'people', options: [['u1', 'Asha'], ['u2', 'Ravi']] }],
    rows: [{ id: 'a', name: 'Count the cash', values: { people: ['u1'] }, used: 1, usedText: '1 users', subs: 0, locked: {} }],
  } } });
  open('fixed-tasks');
  expect((await screen.findAllByText(/Asha/)).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByRole('textbox', { name: /Name/ }), { target: { value: 'Clean the machine' } });
  fireEvent.mouseDown(dialog.getByRole('combobox'));
  fireEvent.click(await screen.findByRole('option', { name: 'Ravi' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/api/masters/fixed-tasks', { name: 'Clean the machine', people: ['u2'] }));
});
