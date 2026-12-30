import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { get, auth } = vi.hoisted(() => ({ get: vi.fn(), auth: { userName: 'Asha', userGroup: 'Admin User' } }));
vi.mock('../apiClient.js', () => ({ default: { get } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));
import PeopleBar from './PeopleBar';

const order = (n, extra) => ({ orderId: `o${n}`, orderNumber: String(n), customerName: `Customer ${n}`, stage: 'print', ...extra });
beforeEach(() => {
  auth.userGroup = 'Admin User';
  get.mockImplementation(async (url) => ({ data: url.includes('GetUserList') ? { result: ['Asha', 'Meena', 'Zoya'].map((User_name) => ({ User_name, User_uuid: `u-${User_name}` })) }
    : url.includes('Attendance') ? { result: [{ Employee_uuid: 'u-Meena', User: [{ Type: 'In' }] }, { Employee_uuid: 'u-Asha', User: [] }] }
    : url.includes('overview') ? { byUser: [{ userName: 'Unassigned', tasks: [order(1)] }, { userName: 'meena', tasks: [order(2), order(3, { overdue: true })] }] }
      : { result: [{ _id: 't1', User: 'Meena', Usertask_name: 'Call the vendor', Status: 'Pending' }, { _id: 't2', User: 'Asha', Usertask_name: 'Old', Status: 'Completed' }] } }));
});
const open = () => render(<MemoryRouter><PeopleBar /></MemoryRouter>);

it('shows every user with attendance, busiest first, then orders nobody has', async () => {
  open();
  const bar = await screen.findByRole('group', { name: 'Pending work of each person' });
  expect(within(bar).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Meena: 3 pending, 1 late, present today', 'Asha: 0 pending, absent today', 'Zoya: 0 pending, absent today', 'Unassigned: 1 pending']);
});

it("opens a person's orders and tasks", async () => {
  open();
  fireEvent.click(await screen.findByRole('button', { name: /^Meena/ }));
  const popup = await screen.findByRole('dialog');
  expect(within(popup).getByText('Call the vendor')).toBeInTheDocument();
  expect(within(popup).getAllByText(/Customer \d/).map((e) => e.textContent)).toEqual(['3 · Customer 3', '2 · Customer 2']);
});

it("does not show staff other people's own tasks", async () => {
  auth.userGroup = 'Office User';
  open();
  expect(await screen.findByRole('button', { name: 'Meena: 2 pending, 1 late, present today' })).toBeInTheDocument();
});
