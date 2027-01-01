import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import axios from '../apiClient';
import { AuthProvider } from '../context/AuthContext';
import Login from './login';

vi.mock('../apiClient', () => ({ default: { get: vi.fn(), post: vi.fn() }, getApiBase: () => '' }));

beforeEach(() => localStorage.clear());

it('a trial copy without Google Drive still opens Home', async () => {
  axios.post.mockResolvedValue({ data: { status: 'exist', token: 't', userGroup: 'Admin User' } });
  axios.get.mockResolvedValue({ data: { testMode: true, connected: false, oauthConfigured: true } });
  const { container } = render(
    <MemoryRouter initialEntries={['/admin-login']}>
      <AuthProvider><Routes><Route path="/admin-login" element={<Login />} /><Route path="/home" element={<p>Home page</p>} /></Routes></AuthProvider>
    </MemoryRouter>
  );
  const [name, password] = container.querySelectorAll('input');
  fireEvent.change(name, { target: { value: 'Boss' } });
  fireEvent.change(password, { target: { value: 'secret-1' } });
  fireEvent.submit(container.querySelector('form'));
  await waitFor(() => expect(screen.getByText('Home page')).toBeTruthy());
});
