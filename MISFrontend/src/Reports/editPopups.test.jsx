import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios from '../apiClient.js';
import EditUser from './editUser';
import EditCustomer from './editCustomer';
import TransactionEditModal from '../Components/TransactionEditModal';

vi.mock('../apiClient.js', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

const user = { User_name: 'Asha', Mobile_number: '9876543210', User_group: 'Office User', Allowed_Task_Groups: ['Design', 'Old Group'], Capabilities: ['design'], AccountID: 'a1' };
const customer = { Customer_name: 'City Cards', Mobile_number: '9876543210', Customer_group: 'Customer', Status: 'active', Tags: ['vip'], PartyRoles: ['customer'] };

beforeEach(() => {
  vi.clearAllMocks();
  axios.put.mockResolvedValue({ data: { success: true } });
  axios.get.mockImplementation(async (url) => {
    if (/usergroup/i.test(url)) return { data: { success: true, result: [{ User_group: 'Office User' }] } };
    if (/taskgroup/i.test(url)) return { data: { success: true, result: [{ Task_group: 'Design' }, { Task_group: 'Print' }] } };
    if (/customergroup/i.test(url)) return { data: { success: true, result: [{ Customer_group: 'Customer' }] } };
    if (/accounts/.test(url)) return { data: { accounts: [{ Account_uuid: 'a1', Account_name: 'Asha Salary' }] } };
    return { data: { success: true, result: /users/.test(url) ? user : customer } };
  });
});

it('saves a user with a newly ticked task group and keeps the old choices', async () => {
  const close = vi.fn();
  render(<EditUser userId="u1" closeModal={close} />);
  await screen.findByDisplayValue('Asha');
  fireEvent.mouseDown(screen.getByLabelText('Allowed Task Groups'));
  fireEvent.click(await screen.findByRole('option', { name: 'Print' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(axios.put).toHaveBeenCalledWith('/api/users/update/u1', { ...user, Allowed_Task_Groups: ['Design', 'Old Group', 'Print'] });
});

it('lets several customer tags be typed with commas', async () => {
  const close = vi.fn();
  render(<EditCustomer customerId="c1" closeModal={close} />);
  await screen.findByDisplayValue('City Cards');
  const tags = screen.getByLabelText('Tags');
  fireEvent.change(tags, { target: { value: 'vip,' } });
  expect(tags.value).toBe('vip,');
  fireEvent.change(tags, { target: { value: 'vip, school' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(axios.put.mock.calls[0][1]).toMatchObject({ Customer_name: 'City Cards', Tags: ['vip', 'school', 'customer'] });
});

it('sends the edited amount with the same accounts', async () => {
  const save = vi.fn().mockResolvedValue();
  render(<TransactionEditModal open onClose={vi.fn()} onSave={save} accountOptions={[{ uuid: 'a', name: 'Cash' }, { uuid: 'b', name: 'City Cards' }]}
    initialData={{ Transaction_id: 7, Transaction_uuid: 't7', Transaction_date: '2026-12-01', Amount: 200, Credit_id: 'b', Debit_id: 'a' }} />);
  fireEvent.change(screen.getByLabelText('Amount (₹)'), { target: { value: '250' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ Transaction_uuid: 't7', Amount: 250, Credit_id: 'b', Debit_id: 'a' })));
});
