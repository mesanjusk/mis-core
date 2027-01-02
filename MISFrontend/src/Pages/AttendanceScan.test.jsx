import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

it('each task is tapped and marked; the day ends only after all are', async () => {
  signIn('attendance');
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  const work = [{ id: 'fixed:Clean', kind: 'fixed', title: 'Clean' }, { id: 'task:1', kind: 'task', title: 'Call the vendor' }, { id: 'task:2', kind: 'task', title: 'Make the bill' }, { id: 'design:f1', kind: 'design', title: 'Free card', optional: true }];
  const day = { name: 'Ramesh', marks: [{ Type: 'In', Time: '09:35:06' }], next: ['Lunch Out', 'Out'], work, reasons: ['Waiting for customer'], people: [{ uuid: 'u2', name: 'Suresh', started: true }] };
  axios.post.mockImplementation(async (url, body) => {
    if (url.endsWith('/mark')) return { data: { ...day, work: undefined, next: [] } };
    if (url.endsWith('/work')) {
      const answer = body.to ? { done: false, givenTo: 'Suresh' } : { done: body.done, reason: body.reason };
      day.work = day.work.map((w) => (w.id === body.id ? { ...w, answer } : w));
    }
    return { data: { ...day } };
  });
  const sent = () => axios.post.mock.calls.at(-1)[1];
  open('/scan-attendance?code=abc');
  fireEvent.click(await screen.findByText('Clean'));
  fireEvent.click(screen.getByText('Complete'));
  expect(await screen.findByText('Your tasks today: 1 of 3 marked')).toBeTruthy();
  expect(sent()).toEqual({ code: 'abc', id: 'fixed:Clean', done: true });

  expect(screen.getByText('End day')).toBeDisabled();
  expect(screen.getByText(/2 left/)).toBeTruthy();

  fireEvent.click(screen.getByText('Call the vendor'));
  fireEvent.click(screen.getByText('Pending'));
  fireEvent.click(screen.getByText('Waiting for customer'));
  expect(await screen.findByText('Your tasks today: 2 of 3 marked')).toBeTruthy();
  expect(sent()).toEqual({ code: 'abc', id: 'task:1', done: false, reason: 'Waiting for customer' });

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByText('Make the bill'));
  fireEvent.click(screen.getByText('Give to someone for today'));
  fireEvent.click(screen.getByText('Suresh'));
  expect(await screen.findByText('Given to Suresh')).toBeTruthy();
  expect(sent()).toEqual({ code: 'abc', id: 'task:2', to: 'u2' });

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByText('End day'));
  expect(await screen.findByText('Your day is complete.')).toBeTruthy();
  expect(axios.post).toHaveBeenLastCalledWith('/api/attendance/qr/mark', { code: 'abc', type: 'Out' });
});

it('a page left open shows the new day when it is looked at again', async () => {
  signIn('attendance');
  axios.post.mockResolvedValueOnce({ data: { name: 'Ramesh', marks: [{ Type: 'In', Time: '09:35:06' }, { Type: 'Out', Time: '19:00:00' }], next: [] } })
    .mockResolvedValue({ data: { name: 'Ramesh', marks: [], next: ['In'] } });
  open('/scan-attendance?code=abc');
  expect(await screen.findByText('Your day is complete.')).toBeTruthy();
  fireEvent(document, new Event('visibilitychange'));
  expect(await screen.findByText('Start day')).toBeTruthy();
});

it('says the server is starting and opens by itself when it answers', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    signIn('attendance');
    axios.post.mockRejectedValueOnce(new Error('Network Error'))
      .mockRejectedValueOnce({ response: { status: 429, data: '<html>' } })
      .mockImplementation(api);
    open('/scan-attendance?code=abc');
    expect(await screen.findByText(/server is starting/)).toBeTruthy();
    await vi.advanceTimersByTimeAsync(5000);
    expect(screen.getByText(/server is starting/)).toBeTruthy();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await screen.findByText('Start day')).toBeTruthy();
    expect(screen.queryByText(/server is starting/)).toBeNull();
  } finally { vi.useRealTimers(); }
});

it('stops trying after a while, and says when the phone has no internet', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  try {
    signIn('attendance');
    axios.post.mockRejectedValue(new Error('Network Error'));
    open('/scan-attendance?code=abc');
    await vi.advanceTimersByTimeAsync(160000);
    expect(screen.getByText(/not answering/)).toBeTruthy();
    const tries = axios.post.mock.calls.length;
    await vi.advanceTimersByTimeAsync(30000);
    expect(axios.post.mock.calls.length).toBe(tries);
    online.mockReturnValue(false);
    fireEvent.click(screen.getByText('Check again'));
    expect(await screen.findByText(/No internet on this phone/)).toBeTruthy();
  } finally { online.mockRestore(); vi.useRealTimers(); }
});

it('a Day Book task opens the camera, and is complete when the checked page is saved', async () => {
  URL.createObjectURL = vi.fn(() => 'blob:page');
  URL.revokeObjectURL = vi.fn();
  signIn('attendance');
  const task = { id: 'fixed:Day Book', kind: 'fixed', title: 'Day Book', photo: true };
  const now = (work) => ({ data: { name: 'Ramesh', marks: [{ Type: 'In', Time: '09:35:06' }], next: ['Out'], work, reasons: [], people: [], message: '2 entries saved.' } });
  const rows = [{ party: 'HMV', amount: '2000', direction: 'in', book: 'cash', mode: 'cash' }, { party: 'Tea', amount: '?', direction: 'out', book: 'cash', mode: 'cash', unsure: true }];
  axios.post.mockImplementation((url) => Promise.resolve(url.endsWith('/read') ? { data: { result: { date: '2027-01-02', opening_balance: 745, closing_balance: 2700, rows } } }
    : now([url.endsWith('/save') ? { ...task, answer: { done: true } } : task])));
  open('/scan-attendance?code=abc');
  fireEvent.click(await screen.findByText('Day Book'));
  expect(screen.queryByRole('button', { name: 'Complete' })).toBeNull();
  const camera = screen.getByLabelText('Take photo of the Day Book');
  expect(camera.getAttribute('capture')).toBe('environment');
  fireEvent.change(camera, { target: { files: [new File(['x'], 'p.jpg', { type: 'image/jpeg' })] } });
  const save = await screen.findByRole('button', { name: /^Save 2 lines/ });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getAllByLabelText('Amount')[1], { target: { value: '45' } });
  expect(screen.getByText('The cash agrees with the closing balance.')).toBeTruthy();
  fireEvent.click(save);
  expect(await screen.findByText('Day Book: 2 entries saved.')).toBeTruthy();
  const [url, sent] = axios.post.mock.calls.at(-1);
  expect(url).toBe('/api/attendance/qr/daybook/save');
  expect(sent).toMatchObject({ code: 'abc', id: 'fixed:Day Book', date: '2027-01-02', rows: [{ party: 'HMV' }, { amount: '45' }] });
  expect(screen.getByText('End day')).not.toBeDisabled();
});
