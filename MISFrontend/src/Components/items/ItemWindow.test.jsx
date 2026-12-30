import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { get, post, put } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock('../../apiClient.js', () => ({ default: { get, post, put, interceptors: { response: { use: vi.fn(), eject: vi.fn() } } } }));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ isAdmin: true }) }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
import ItemWindow from './ItemWindow';

const item = { _id: 'm1', Item_uuid: 'i1', Item_name: 'Visiting Card', Item_group: 'Cards', unit: 'Nos', defaultSaleRate: 2, itemType: 'finished_item', executionMode: 'vendor', reorderLevel: 5, description: 'Old note', workSteps: [{ name: 'Design', usual: true, costType: 'none', costAmount: 0 }] };
const photo = { url: 'https://x/a.jpg', publicId: 'a', kind: 'thumbnail', alt: 'Card' };
const view = { itemUuid: 'i1', revision: 3, status: 'published', groupName: 'Cards', basic: { title: 'Visiting Card', description: 'Website text', size: 'A7', category: 'g1', unit: 'Nos', quantityPricing: [] }, displayMedia: { items: [photo] }, templateMedia: [{ url: 'https://x/t.png', role: 'blank' }], design: {}, production: {}, seo: { slug: 'visiting-card' } };
const groups = [{ Item_group: 'Cards', defaultItemType: 'finished_item' }, { Item_group: 'Paper stock', defaultItemType: 'raw_material' }];

beforeEach(() => {
  vi.clearAllMocks();
  get.mockImplementation(async (url) => {
    if (url.includes('GetItemgroupList')) return { data: { success: true, result: groups } };
    if (url.includes('name-check')) return { data: { exists: false } };
    if (url === '/api/items/m1') return { data: { success: true, result: item } };
    if (url.startsWith('/api/website-items/')) return { data: { result: view } };
    if (url === '/api/item-designs') return { data: { result: { item: { title: 'Visiting Card' }, designs: [] } } };
    return { data: { success: true, result: [] } };
  });
  put.mockResolvedValue({ data: { success: true, result: {} } });
  post.mockImplementation(async (url) => (url.includes('/uploads') ? { data: { result: { url: 'https://x/new.jpg', publicId: 'new' } } } : { data: { success: true, result: { ...item, Item_name: 'Art Card' } } }));
});
const open = (props) => { const onClose = vi.fn(); render(<MemoryRouter><ItemWindow onClose={onClose} {...props} /></MemoryRouter>); return onClose; };
const choose = async (label, option) => { fireEvent.mouseDown(screen.getByLabelText(label)); fireEvent.click(await screen.findByRole('option', { name: option })); };
const addPhoto = () => fireEvent.change(screen.getByLabelText('Item photos'), { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } });

it('adds an item with its photo in one Save', async () => {
  const onClose = open();
  await waitFor(() => expect(get).toHaveBeenCalled());
  for (const gone of [/item type/i, /description/i, /execution/i, /reorder/i, /purchase rate/i]) expect(screen.queryByLabelText(gone)).toBeNull();
  fireEvent.change(screen.getByLabelText(/Item name/), { target: { value: 'Art Card' } });
  await choose(/Item group/, 'Cards');
  addPhoto();
  await screen.findByAltText('Main photo');
  fireEvent.click(screen.getByRole('button', { name: 'Save item' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(post.mock.calls.find(([u]) => u === '/api/items/addItem')[1]).toMatchObject({ Item_name: 'Art Card', Item_group: 'Cards', itemType: 'finished_item' });
  expect(put.mock.calls[0][0]).toBe('/api/website-items/i1');
  expect(put.mock.calls[0][1].displayMedia.items).toMatchObject([{ url: 'https://x/new.jpg', kind: 'thumbnail' }]);
});

it('keeps the item when only its photos fail, and tries just the photos again', async () => {
  const onClose = open();
  fireEvent.change(screen.getByLabelText(/Item name/), { target: { value: 'Art Card' } });
  await waitFor(() => expect(get).toHaveBeenCalled());
  await choose(/Item group/, 'Cards');
  addPhoto();
  await screen.findByAltText('Main photo');
  put.mockRejectedValueOnce({ response: { data: { message: 'No line' } } });
  fireEvent.click(screen.getByRole('button', { name: 'Save item' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(post.mock.calls.filter(([u]) => u === '/api/items/addItem')).toHaveLength(1);
  expect(put).toHaveBeenCalledTimes(2);
});

it('takes the kind of item from its group, without website photos for raw material', async () => {
  open();
  await waitFor(() => expect(get).toHaveBeenCalled());
  await choose(/Item group/, 'Paper stock');
  expect(screen.queryByText('Photos for the website')).toBeNull();
  expect(screen.queryByRole('tab', { name: 'Work for this item' })).toBeNull();
});

it('edits in tabs and saves only what changed', async () => {
  const onClose = open({ itemId: 'm1' });
  fireEvent.change(await screen.findByDisplayValue('Visiting Card'), { target: { value: 'Visiting Card Gold' } });
  expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Item details', 'Work for this item', 'Photos and designs', 'Add-ons']);
  fireEvent.click(screen.getByRole('tab', { name: 'Work for this item' }));
  fireEvent.click(screen.getByLabelText('Remove Design'));
  fireEvent.click(screen.getByRole('tab', { name: 'Photos and designs' }));
  fireEvent.click(await screen.findByLabelText('Show on sanjusk.in'));
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  const sent = Object.fromEntries(put.mock.calls);
  expect(sent['/api/items/update/m1']).toEqual({ Item_name: 'Visiting Card Gold' });
  expect(sent['/api/items/work-steps/i1']).toEqual({ steps: [], wholeGroup: false });
  // Text, size and templates set elsewhere stay as they were.
  expect(sent['/api/website-items/i1']).toMatchObject({ status: 'hidden', basic: { description: 'Website text', size: 'A7' }, templateMedia: [{ url: 'https://x/t.png' }], displayMedia: { items: [{ url: 'https://x/a.jpg' }] } });
});
