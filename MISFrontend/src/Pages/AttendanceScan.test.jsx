import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import axios from '../apiClient';
import { AuthProvider } from '../context/AuthContext';
import AttendanceScan from './AttendanceScan';
import Login from './login';
import { RequireAuth } from '../Components/routeGuards';

vi.mock('../apiClient', () => ({ default: { get: vi.fn(), post: vi.fn() }, getApiBase: () => '' }));

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.clearAllMocks(); });

const open = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <AuthProvider><Routes>
      <Route path="/scan-attendance" element={<AttendanceScan />} />
      <Route path="/login" element={<Login />} />
      <Route path="/home" element={<RequireAuth><p>Home page</p></RequireAuth>} />
    </Routes></AuthProvider>
  </MemoryRouter>
);

const api = (url, body) => {
  if (url === '/api/users/login') return Promise.resolve({ data: { token: 't', userGroup: 'Office User' } });
  if (url === '/api/attendance/qr/today') return Promise.resolve({ data: { name: 'Ramesh', marks: [], next: ['In'] } });
  return Promise.resolve({ data: { name: 'Ramesh', marks: [{ Type: body.type, Time: '09:35:06' }], next: ['Lunch Out', 'Out'] } });
};

it('a signed-out person signs in, returns to the scan and starts the day', async () => {
  axios.post.mockImplementation(api);
  const { container } = open('/scan-attendance?code=abc');
  const [name, password] = container.querySelectorAll('input');
  fireEvent.change(name, { target: { value: 'Ramesh' } });
  fireEvent.change(password, { target: { value: 'secret-1' } });
  fireEvent.submit(container.querySelector('form'));

  fireEvent.click(await screen.findByText('Start day'));
  expect(axios.post).toHaveBeenCalledWith('/api/users/login', { User_name: 'Ramesh', Password: 'secret-1', attendanceOnly: true });
  expect(screen.queryByText('Open MIS')).toBeNull();
  expect(await screen.findByText('9:35 AM')).toBeTruthy();
  expect(axios.post).toHaveBeenLastCalledWith('/api/attendance/qr/mark', { code: 'abc', type: 'In' });
  expect(axios.get).not.toHaveBeenCalled(); // no Google Drive check on the way
  expect(sessionStorage.length).toBe(0);
});

it('shows why an old QR is refused', async () => {
  localStorage.setItem('mis_userName', 'Ramesh');
  localStorage.setItem('mis_token', 't');
  axios.post.mockRejectedValue({ response: { status: 400, data: { message: 'This QR is not valid any more.' } } });
  open('/scan-attendance?code=old');
  expect(await screen.findByText('This QR is not valid any more.')).toBeTruthy();
});

it('a login by link opens the attendance page only, until a password is used', async () => {
  localStorage.setItem('mis_userName', 'Ramesh');
  localStorage.setItem('mis_token', `h.${btoa(JSON.stringify({ scope: 'attendance' }))}.s`);
  const home = open('/home');
  expect(await screen.findByText(/Scan the QR in the office/)).toBeTruthy();
  expect(screen.queryByText('Home page')).toBeNull();
  expect(screen.queryByText('Open MIS')).toBeNull();
  expect(axios.post).not.toHaveBeenCalled();
  home.unmount();
  open('/login');
  expect(await screen.findByText('Sign In')).toBeTruthy();
});
