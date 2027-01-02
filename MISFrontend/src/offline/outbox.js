// Entries made without internet. They are kept in the browser database and sent,
// oldest first, when the server can be reached again.
//
// An entry carries a save key from its first try, and the server saves a key only
// once (MISBackend/src/middleware/saveOnce.js). So it is safe to send an entry
// again when nobody knows whether the first try arrived.
import { sessionUserId } from '../utils/authStorage';
import { withStore } from './db';
import { setOfflineState } from './status';

const packed = (data) => (data instanceof FormData ? { form: [...data.entries()] } : { json: typeof data === 'string' ? JSON.parse(data) : data });
function unpacked({ form, json }) {
  if (!form) return json;
  const data = new FormData();
  form.forEach(([name, value]) => data.append(name, value));
  return data;
}

/** The entries of the person who is signed in. */
export async function outboxEntries() {
  const user = sessionUserId();
  return ((await withStore('outbox', 'readonly', (store) => store.getAll())) || []).filter((entry) => entry.user === user);
}

// The other tabs show the same count.
const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('mis-outbox');
if (tabs) tabs.onmessage = () => countOutbox();
async function changed() {
  await countOutbox();
  tabs?.postMessage('changed');
}

export async function countOutbox() {
  const entries = await outboxEntries().catch(() => []);
  const refused = entries.filter((entry) => entry.error).length;
  setOfflineState({ waiting: entries.length - refused, refused });
}

/** Resolves only when the entry is on the disk. */
export async function addToOutbox(config) {
  await withStore('outbox', 'readwrite', (store) => store.add({
    user: sessionUserId(),
    label: config.offlineSave,
    method: config.method,
    url: config.url,
    params: config.params,
    body: packed(config.data),
    at: Date.now(),
    error: '',
  }));
  await changed();
  // Ask the browser not to clear the database when the disk is nearly full.
  navigator.storage?.persist?.().catch(() => {});
}

export async function removeEntry(id) {
  await withStore('outbox', 'readwrite', (store) => store.delete(id));
  await changed();
}

const setError = (entry, error) => withStore('outbox', 'readwrite', (store) => store.put({ ...entry, error }));

/** A refused entry goes with the next round again. */
export async function tryAgain(entry) {
  await setError(entry, '');
  await changed();
}

// The server is there, but not for this now: everything waits for the next round.
const laterStatus = new Set([401, 408, 425, 429, 502, 503, 504]);

async function sendAll(request) {
  let sent = 0;
  for (const entry of (await outboxEntries()).filter((e) => !e.error)) {
    // Signed out, or someone else signed in, while sending.
    if (entry.user !== sessionUserId()) break;
    try {
      await request({ method: entry.method, url: entry.url, params: entry.params, data: unpacked(entry.body) });
    } catch (error) {
      const { status, data } = error.response || {};
      if (!status || laterStatus.has(status) || data?.code === 'SAVE_RUNNING') break;
      if (status >= 400) {
        await setError(entry, String(data?.message || 'The server did not accept this entry.'));
        tabs?.postMessage('changed');
        continue;
      }
      // Below 400 it was accepted and waits for an approval.
    }
    await removeEntry(entry.id);
    sent += 1;
  }
  return sent;
}

let running = null;

/** Sends what waits. One tab at a time; resolves with how many entries were saved. */
export function sendOutbox(request) {
  if (running) return running;
  const work = async () => {
    setOfflineState({ sending: true });
    try { return await sendAll(request); } finally {
      await countOutbox();
      setOfflineState({ sending: false });
    }
  };
  running = Promise.resolve(navigator.locks
    ? navigator.locks.request('mis-outbox', { ifAvailable: true }, (lock) => (lock ? work() : 0))
    : work()).catch(() => 0).finally(() => { running = null; });
  return running;
}
