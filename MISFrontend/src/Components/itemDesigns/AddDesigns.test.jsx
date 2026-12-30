import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../apiClient.js', () => ({ default: { get, post } }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
import AddDesigns from './AddDesigns';

const file = (name, type = 'image/jpeg') => new File(['x'], name, { type });
const created = () => post.mock.calls.filter(([url]) => url === '/api/item-designs').map(([, body]) => body);
const choose = (...files) => fireEvent.change(screen.getByLabelText('Photos of new designs'), { target: { files } });
const open = (existing = []) => { const onAdded = vi.fn(); render(<AddDesigns itemUuid="i1" existing={existing} onAdded={onAdded} />); return onAdded; };

beforeEach(() => {
  vi.resetAllMocks();
  get.mockResolvedValue({ data: { result: { displayMedia: { items: [{ url: 'own1' }, { url: 'own2' }] } } } });
  let u = 0;
  post.mockImplementation(async (url) => ({ data: { result: url.includes('/uploads') ? { url: `u${u += 1}`, publicId: 'p' + u } : {} } }));
});

it('makes a published design of every photo, with nothing else to fill in', async () => {
  const added = open([{ name: 'Design 1', status: 'published', sortOrder: 4 }, { name: 'design 3', status: 'draft' }]);
  choose(file('ramesh final.jpg'), file('b.png', 'image/png'), file('c.pdf', 'application/pdf'));
  await waitFor(() => expect(added).toHaveBeenCalled());
  expect(created()).toMatchObject([
    { itemUuid: 'i1', name: 'Design 4', status: 'published', sortOrder: 5, photos: [{ url: 'u1', kind: 'original' }] },
    { name: 'Design 5', sortOrder: 6, photos: [{ url: 'u2' }] },
  ]);
  expect(get).not.toHaveBeenCalled();
});

it("keeps the item's own photos as the first design", async () => {
  const added = open();
  choose(file('a.jpg'));
  await waitFor(() => expect(added).toHaveBeenCalled());
  expect(created().map((d) => [d.name, d.photos.map((p) => p.url)])).toEqual([['Design 1', ['own1', 'own2']], ['Design 2', ['u1']]]);
});

it('tries only the missing photos again after an error', async () => {
  const works = post.getMockImplementation();
  let creates = 0;
  post.mockImplementation(async (url) => { if (url === '/api/item-designs' && (creates += 1) === 2) throw Object.assign(new Error(), { response: { data: { message: 'Server is busy.' } } }); return works(url); });
  const added = open([{ name: 'Design 1', status: 'published', sortOrder: 0 }]);
  choose(file('a.jpg'), file('b.jpg'));
  expect((await screen.findByRole('alert')).textContent).toContain('1 design added. 1 photo was not added: Server is busy.');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(added).toHaveBeenCalledTimes(2));
  expect(post.mock.calls.filter(([url]) => url.includes('/uploads'))).toHaveLength(2);
  expect(screen.queryByRole('alert')).toBeNull();
});
