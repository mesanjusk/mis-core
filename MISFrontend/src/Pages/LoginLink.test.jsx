import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import axios from '../apiClient';
import StaffLoginLinks from '../Components/StaffLoginLinks';
import { AuthProvider } from '../context/AuthContext';
import LoginLink from './LoginLink';
import OfficePcs from './OfficePcs';

const limited = `h.${btoa(JSON.stringify({ scope: 'attendance' }))}.s`;

vi.mock('../apiClient', () => ({ default: { get: vi.fn(), post: vi.fn() }, getApiBase: () => '' }));

beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); window.location.hash = '#secret-token'; });

const open = (props) => render(<MemoryRouter><AuthProvider><LoginLink {...props} /></AuthProvider></MemoryRouter>);

it('signs in only on the button, and the browser remembers', async () => {
  axios.post.mockResolvedValue({ data: { token: limited, userName: 'Ramesh', userGroup: 'Office User' } });
  open();
  expect(axios.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Sign in on this phone'));
  expect(await screen.findByText('Welcome, Ramesh')).toBeTruthy();
  expect(axios.post).toHaveBeenCalledWith('/api/users/login-link', { token: 'secret-token' });
  expect(localStorage.getItem('mis_token')).toBe(limited);
  expect(screen.queryByText('Open MIS')).toBeNull();
  expect(window.location.hash).toBe('');
});

it('warns before replacing a full login', () => {
  localStorage.setItem('mis_userName', 'Boss');
  localStorage.setItem('mis_token', 't');
  open();
  expect(screen.getByText(/change it to attendance only/)).toBeTruthy();
});

it('a used link says so', async () => {
  axios.post.mockRejectedValue({ response: { data: { message: 'This link was already used or is too old.' } } });
  open();
  fireEvent.click(screen.getByText('Sign in on this phone'));
  expect(await screen.findByText('This link was already used or is too old.')).toBeTruthy();
  expect(screen.queryByText('Sign in on this phone')).toBeNull();
});

it('gives the super admin a WhatsApp button for the person', async () => {
  axios.get.mockResolvedValue({ data: { result: [{ User_uuid: 'u1', User_name: 'Ramesh', User_group: 'Office User' }] } });
  axios.post.mockResolvedValue({ data: { links: [{ userUuid: 'u1', name: 'Ramesh', mobile: '9000000001', token: 'abc' }] } });
  render(<StaffLoginLinks />);
  fireEvent.click(await screen.findByText('Make link'));
  const href = (await screen.findByText('WhatsApp')).getAttribute('href');
  expect(href).toMatch(/^https:\/\/wa\.me\/919000000001\?text=/);
  expect(decodeURIComponent(href)).toContain('/login-link#abc');
});

it('a PC link opens the MIS on that PC', async () => {
  axios.post.mockResolvedValue({ data: { token: `h.${btoa(JSON.stringify({ scope: 'office_pc' }))}.s`, userName: 'PC 1', userGroup: 'Office User' } });
  open({ pc: true });
  fireEvent.click(screen.getByText('Sign in on this PC'));
  expect((await screen.findByText('Open MIS')).getAttribute('href')).toBe('/home');
});

it('the admin adds a PC and makes its link', async () => {
  axios.get.mockResolvedValue({ data: { result: [{ User_uuid: 'p1', User_name: 'PC 1' }] } });
  axios.post.mockResolvedValue({ data: { links: [{ userUuid: 'p1', token: 'abc' }] } });
  render(<OfficePcs />);
  await screen.findByText('Not signed in');
  await waitFor(() => expect(screen.getByText('Make link')).toBeEnabled());
  fireEvent.click(screen.getByText('Make link'));
  expect((await screen.findByLabelText('Link of PC 1')).value).toMatch(/\/pc-link#abc$/);
  expect(axios.post).toHaveBeenCalledWith('/api/users/login-links', { userUuids: ['p1'] });
});
