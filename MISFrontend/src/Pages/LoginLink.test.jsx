import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import axios from '../apiClient';
import StaffLoginLinks from '../Components/StaffLoginLinks';
import { AuthProvider } from '../context/AuthContext';
import LoginLink from './LoginLink';

const limited = `h.${btoa(JSON.stringify({ scope: 'attendance' }))}.s`;

vi.mock('../apiClient', () => ({ default: { get: vi.fn(), post: vi.fn() }, getApiBase: () => '' }));

beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); window.location.hash = '#secret-token'; });

const open = () => render(<MemoryRouter><AuthProvider><LoginLink /></AuthProvider></MemoryRouter>);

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
