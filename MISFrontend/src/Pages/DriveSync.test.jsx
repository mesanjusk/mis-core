import { beforeEach, expect, test, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../apiClient', () => ({ default: api }));
vi.mock('../services/customerService', () => ({ fetchCustomers: vi.fn(async () => ({ data: { result: [{ Customer_uuid: 'c1', Customer_name: 'Asha Patil' }] } })) }));
import DriveSync from './DriveSync';

const item = (over) => ({ id: 'f1', name: '3 Asha Card.cdr', kind: 'enquiry', action: 'ask', folder: '1.New Design', link: '', files: 1, prints: 0, number: '', customer: '', newCustomer: false, work: '', message: 'Whose work is this?', suggestions: [{ uuid: 'c1', name: 'Asha Patil' }], entries: [], person: 'Asha', ...over });
const answer = (over = {}) => ({ data: { result: { on: false, testing: false, canChange: true, from: '2027-01-01', lastRunAt: null, error: '', folders: { daily: { name: '0 Today', link: 'x' }, archive: { name: '1 Month', link: 'y' } }, items: null, ...over } } });
const open = () => render(<MemoryRouter><DriveSync /></MemoryRouter>);
beforeEach(() => { api.get.mockReset(); api.post.mockReset(); });

test('shows what would happen, and starts only on the button', async () => {
  const items = [item(), item({ id: 'f2', name: '35 Ravi.cdr', action: 'link', kind: 'order', number: '35', prints: 2, files: 3, message: '' })];
  api.get.mockImplementation(async (url) => answer(url.includes('read=1') ? { items } : {}));
  api.post.mockResolvedValue(answer({ on: true, lastRunAt: 'now', items }));
  open();
  expect(await screen.findByText('Needs your answer (1)')).toBeTruthy();
  expect(screen.getByText('Order 35')).toBeTruthy();
  expect(screen.getByText('Job · 2 files')).toBeTruthy();
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Start and bring in 1' }));
  expect(api.post.mock.calls[0][0]).toBe('/api/drive-sync/start?read=1');
  expect(await screen.findByRole('button', { name: 'Stop the sync' })).toBeTruthy();
});

test('the office answers whose work it is', async () => {
  api.get.mockResolvedValue(answer({ items: [item()] }));
  api.post.mockResolvedValue(answer({ items: [] }));
  open();
  fireEvent.click(await screen.findByText('Asha Patil'));
  fireEvent.click(await screen.findByRole('button', { name: 'New work for this customer' }));
  await waitFor(() => expect(api.post.mock.calls[0][1]).toEqual({ id: 'f1', type: 'customer', value: 'c1' }));
});

test('a name that is not in MIS is added as a new customer', async () => {
  api.get.mockResolvedValue(answer({ items: [item()] }));
  api.post.mockResolvedValue(answer({ items: [] }));
  open();
  const box = await screen.findByLabelText('Customer');
  expect(box.value).toBe('Asha');
  fireEvent.change(box, { target: { value: 'Asha Rane' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add as new customer' }));
  await waitFor(() => expect(api.post.mock.calls[0][1]).toEqual({ id: 'f1', type: 'newCustomer', value: 'Asha Rane' }));
});

test('finds the folders first', async () => {
  api.get.mockResolvedValue(answer({ folders: null }));
  api.post.mockRejectedValue({ response: { data: { message: 'Not found' } } });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Find 0 Today and 1 Month' }));
  expect(await screen.findByLabelText('Link of 0 Today')).toBeTruthy();
});

test('the link of 3 Clients is saved on its own', async () => {
  api.get.mockResolvedValue(answer({ on: true, lastRunAt: 'now', clients: null }));
  api.post.mockResolvedValue(answer({ on: true, lastRunAt: 'now', clients: { name: '3 Clients', link: 'z' } }));
  open();
  fireEvent.change(await screen.findByLabelText('Link of 3 Clients'), { target: { value: 'link' } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save 3 Clients' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Save 3 Clients' }));
  expect(await screen.findByRole('link', { name: '3 Clients' })).toBeTruthy();
  expect(api.post.mock.calls[0]).toEqual(['/api/drive-sync/clients?read=1', { link: 'link' }, expect.anything()]);
});
