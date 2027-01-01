import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import axios from '../apiClient';
import { AuthProvider } from '../context/AuthContext';
import AttendanceScan from './AttendanceScan';
import Closed from './Closed';
import { RequireAuth } from '../Components/routeGuards';

vi.mock('../apiClient', () => ({ default: { get: vi.fn(), post: vi.fn() }, getApiBase: () => '' }));

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.clearAllMocks(); });

const open = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <AuthProvider><Routes>
      <Route path="/scan-attendance" element={<AttendanceScan />} />
      <Route path="/login" element={<Closed />} />
      <Route path="/home" element={<RequireAuth><p>Home page</p></RequireAuth>} />
    </Routes></AuthProvider>
  </MemoryRouter>
);

const api = (url, body) => {
  if (url === '/api/attendance/qr/today') return Promise.resolve({ data: { name: 'Ramesh', marks: [], next: ['In'] } });
  return Promise.resolve({ data: { name: 'Ramesh', marks: [{ Type: body.type, Time: '09:35:06' }], next: ['Lunch Out', 'Out'] } });
};

const token = (scope) => `h.${btoa(JSON.stringify(scope ? { scope } : {}))}.s`;
const signIn = (scope) => { localStorage.setItem('mis_userName', 'Ramesh'); localStorage.setItem('mis_token', token(scope)); };

it('starts the day, and takes a full login away from the browser', async () => {
  signIn();
  axios.post.mockImplementation(async (url, body) => {
    const { data } = await api(url, body);
    return { data: url.endsWith('/today') ? { ...data, token: token('attendance') } : data };
  });
  const scan = open('/scan-attendance?code=abc');
  fireEvent.click(await screen.findByText('Start day'));
  expect(await screen.findByText('9:35 AM')).toBeTruthy();
  expect(axios.post).toHaveBeenLastCalledWith('/api/attendance/qr/mark', { code: 'abc', type: 'In' });
  scan.unmount();
  open('/home');
  expect(await screen.findByText(/Scan the QR in the office/)).toBeTruthy();
  expect(screen.queryByText('Home page')).toBeNull();
});

it('a phone that is not set up is told to ask for a link, with no password form', () => {
  const { container } = open('/scan-attendance?code=abc');
  expect(screen.getByText(/Ask the admin for your attendance link/)).toBeTruthy();
  expect(container.querySelector('input')).toBeNull();
  expect(axios.post).not.toHaveBeenCalled();
});

it('shows why an old QR is refused', async () => {
  localStorage.setItem('mis_userName', 'Ramesh');
  localStorage.setItem('mis_token', 't');
  axios.post.mockRejectedValue({ response: { status: 400, data: { message: 'This QR is not valid any more.' } } });
  open('/scan-attendance?code=old');
  expect(await screen.findByText('This QR is not valid any more.')).toBeTruthy();
});

it('a phone login opens the attendance page only, whatever address is typed', async () => {
  for (const path of ['/home', '/login']) {
    signIn('attendance');
    const page = open(path);
    expect(await screen.findByText(/Scan the QR in the office/)).toBeTruthy();
    expect(screen.queryByText('Home page')).toBeNull();
    page.unmount();
  }
  expect(axios.post).not.toHaveBeenCalled();
});

it('without a login there is no sign-in form; an office PC goes straight in', () => {
  const closed = open('/login');
  expect(screen.getByText(/opens only on the office PCs/)).toBeTruthy();
  expect(closed.container.querySelector('input')).toBeNull();
  closed.unmount();
  signIn('office_pc');
  open('/login');
  expect(screen.getByText('Home page')).toBeTruthy();
});

it('the day ends only after each task is complete or pending with a reason', async () => {
  signIn('attendance');
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  const work = [{ id: 'fixed:Clean', kind: 'fixed', title: 'Clean' }, { id: 'task:1', kind: 'task', title: 'Call the vendor' }];
  const day = { name: 'Ramesh', marks: [{ Type: 'In', Time: '09:35:06' }], next: ['Lunch Out', 'Out'], work, reasons: ['Waiting for customer'] };
  const added = { id: 'task:2', kind: 'task', title: 'New work' };
  let tries = 0;
  axios.post.mockImplementation(async (url) => {
    if (url.endsWith('/today')) return { data: day };
    tries += 1;
    if (tries === 1) throw { response: { status: 409, data: { message: 'Mark each task', work: [...work, added], reasons: day.reasons } } };
    return { data: { name: 'Ramesh', marks: day.marks, next: [] } };
  });
  open('/scan-attendance?code=abc');
  expect(await screen.findByText('Call the vendor')).toBeTruthy(); // seen after starting the day
  expect(screen.queryByText('Complete')).toBeNull();
  fireEvent.click(screen.getByText('End day'));
  const row = (name) => within(screen.getByRole('group', { name }));
  expect(screen.getByText('2 left to mark')).toBeDisabled();
  fireEvent.click(row('Clean').getByText('Complete'));
  fireEvent.click(row('Call the vendor').getByText('Pending'));
  expect(screen.getByText('1 left to mark')).toBeDisabled();
  fireEvent.click(row('Call the vendor').getByText('Waiting for customer'));
  fireEvent.click(screen.getByText('End day'));
  fireEvent.click(await screen.findByText('New work').then(() => row('New work').getByText('Complete')));
  fireEvent.click(screen.getByText('End day'));
  expect(await screen.findByText('Your day is complete.')).toBeTruthy();
  expect(axios.post).toHaveBeenLastCalledWith('/api/attendance/qr/mark', { code: 'abc', type: 'Out', work: [
    { id: 'fixed:Clean', done: true }, { id: 'task:1', done: false, reason: 'Waiting for customer' }, { id: 'task:2', done: true },
  ] });
});
