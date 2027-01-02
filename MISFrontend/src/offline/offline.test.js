import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import client, { clearApiCache } from '../apiClient';
import { addressOf, forgetCopies, mayKeepCopy } from './copies';
import { outboxEntries, removeEntry, sendOutbox, tryAgain } from './outbox';
import { offlineState, setOfflineState } from './status';
import { barText } from './OfflineBar';

const signIn = (id) => localStorage.setItem('mis_token', `x.${btoa(JSON.stringify({ id }))}.x`);
// The server: null while there is no internet.
let server = null;
const seen = [];
client.defaults.adapter = async (config) => {
  seen.push(config);
  const fail = (extra) => Object.assign(new Error('x'), { config, isAxiosError: true, ...extra });
  const answer = server?.(config);
  if (!answer) throw fail({ code: 'ERR_NETWORK' });
  const response = { headers: {}, config, statusText: '', ...answer };
  if (answer.status >= 400) throw fail({ response });
  return response;
};
const send = () => sendOutbox((config) => client(config));
const receipt = () => client.post('/api/transaction/addTransaction', { Amount: 5 }, { offlineSave: 'Receipt ₹5 from Asha' });

beforeEach(async () => {
  signIn('u1');
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
  await forgetCopies();
  for (const e of await outboxEntries()) await removeEntry(e.id);
  setOfflineState({ online: true, showingSince: null, waiting: 0, refused: 0 });
  clearApiCache();
  seen.length = 0;
  server = null;
});
afterEach(() => vi.useRealTimers());

describe('pages without internet', () => {
  const get = (params) => client.get('/api/customers/GetCustomersList', { params, cache: false });

  it('show the last answer, whatever the order of the parameters', async () => {
    server = () => ({ status: 200, data: { result: ['Asha'] } });
    await get({ page: 1, limit: 5 });
    server = null;
    expect((await get({ limit: 5, page: 1 })).data).toEqual({ result: ['Asha'] });
    expect(offlineState().online).toBe(false);
    await expect(get({ page: 2, limit: 5 })).rejects.toThrow();
  });

  it('never show the copy of someone else, or one from before signing out', async () => {
    server = () => ({ status: 200, data: 1 });
    await get();
    server = null;
    signIn('u2');
    await expect(get()).rejects.toThrow();
    signIn('u1');
    await forgetCopies();
    await expect(get()).rejects.toThrow();
  });

  it('do not take an answer of the server, like a refusal, for being offline', async () => {
    server = () => ({ status: 200, data: 1 });
    await get();
    server = () => ({ status: 403, data: {} });
    await expect(get()).rejects.toMatchObject({ response: { status: 403 } });
    expect(offlineState().online).toBe(true);
  });

  it('do not change anything from an old copy until the page is loaded again', async () => {
    setOfflineState({ showingSince: Date.now() - 3_600_000 });
    server = () => ({ status: 200, data: {} });
    await expect(client.put('/api/orders/updateOrder/1', {})).rejects.toMatchObject({ response: { status: 409 } });
    expect(seen).toHaveLength(0);
    await client.post('/api/orders/addOrder', {}, { offlineSave: 'Order' });
    expect(seen).toHaveLength(1);
  });

  it('keep no copy of sign-in, chats, balances and checks', () => {
    for (const url of ['/api/users/login', '/api/whatsapp/x', '/api/paymentfollowup/balance/1', '/api/items/name-check', '/api/google-drive/status', 'https://x.example/a']) {
      expect(mayKeepCopy({ url })).toBe(false);
    }
    expect(mayKeepCopy({ url: '/api/transaction', offline: false })).toBe(false);
    expect(addressOf({ url: '/a?b=2&a=1', params: { c: undefined, d: 0 } })).toBe('/a?a=1&b=2&d=0');
  });
});

describe('entries without internet', () => {
  it('are kept, then sent once with the key of the first try', async () => {
    await expect(receipt()).rejects.toMatchObject({ savedOffline: true });
    expect(offlineState().waiting).toBe(1);
    const key = seen[0].params.saveKey;
    expect(await send()).toBe(0);
    expect(offlineState().waiting).toBe(1);

    server = () => ({ status: 201, data: { success: true } });
    expect(await send()).toBe(1);
    const last = seen.at(-1);
    expect(last.params.saveKey).toBe(key);
    expect(JSON.parse(last.data)).toEqual({ Amount: 5 });
    expect(await outboxEntries()).toEqual([]);
    expect(await send()).toBe(0);
  });

  it('keep a form with its fields', async () => {
    const form = new FormData();
    form.append('Description', 'Rent');
    await expect(client.post('/api/transaction/addTransaction', form, { offlineSave: 'Payment' })).rejects.toMatchObject({ savedOffline: true });
    server = () => ({ status: 201, data: {} });
    await send();
    expect(seen.at(-1).data.get('Description')).toBe('Rent');
  });

  it('that the server refuses stay, with the reason, and do not hold up the next', async () => {
    await receipt().catch(() => {});
    await receipt().catch(() => {});
    let n = 0;
    server = () => (n++ ? { status: 201, data: {} } : { status: 400, data: { message: 'Wrong account' } });
    expect(await send()).toBe(1);
    const [left] = await outboxEntries();
    expect(left.error).toBe('Wrong account');
    expect(offlineState()).toMatchObject({ waiting: 0, refused: 1 });
    await tryAgain(left);
    expect(await send()).toBe(1);
  });

  it('wait when the server is busy, and belong to the person who made them', async () => {
    await receipt().catch(() => {});
    server = () => ({ status: 503, data: {} });
    expect(await send()).toBe(0);
    server = () => ({ status: 201, data: {} });
    signIn('u2');
    expect(await send()).toBe(0);
    signIn('u1');
    expect(await send()).toBe(1);
  });

  it('are kept only where the page asked for it', async () => {
    await expect(client.post('/api/orders/addStatus', {})).rejects.not.toHaveProperty('savedOffline');
    expect(await outboxEntries()).toEqual([]);
  });
});

it('the bar is silent when all is well', () => {
  const ok = { online: true, showingSince: null, waiting: 0, refused: 0, sending: false };
  expect(barText(ok)).toBeNull();
  expect(barText({ ...ok, online: false, waiting: 2 })).toEqual({ text: 'No internet. You can go on working. 2 entries on this device, not sent yet.', severity: 'warning' });
  expect(barText({ ...ok, refused: 1 }).severity).toBe('error');
});
