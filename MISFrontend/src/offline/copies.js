// Saved copies of what the server answered, for when there is no internet.
import { sessionUserId } from '../utils/authStorage';
import { withStore } from './db';

const KEEP_DAYS = 14;
const KEEP_COUNT = 400;

// Worthless or wrong when old: sign-in, live state, chats, one-time links, and
// checks that are made just before something is saved.
const NEVER = /\/(login|logout|login-links?|auth|auth-url|health|version|status|whatsapp|messages|notifications|qr|balance|name-check|resolve|validate|config-check|go-live|drive-sync|approvals|google-drive|gmail|link)(\/|\?|$)/i;

/** The address with its parameters in one order, however the page wrote them. */
export function addressOf({ url = '', params } = {}) {
  const [path, query = ''] = String(url).split('?');
  const all = [...new URLSearchParams(query)];
  Object.entries(params || {}).forEach(([name, value]) => {
    if (value !== undefined && value !== null) all.push([name, typeof value === 'object' ? JSON.stringify(value) : String(value)]);
  });
  all.sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : 1) : a < b ? -1 : 1));
  const sorted = new URLSearchParams(all).toString();
  return sorted ? `${path}?${sorted}` : path;
}

const keyOf = (config) => `${sessionUserId()}|${addressOf(config)}`;

export function mayKeepCopy(config = {}) {
  const url = String(config.url || '');
  return String(config.method || 'get').toLowerCase() === 'get'
    && config.offline !== false
    && url.startsWith('/')
    && (!config.responseType || config.responseType === 'json')
    && !NEVER.test(url)
    && Boolean(sessionUserId());
}

const pending = new Map();
const whenIdle = (work) => (window.requestIdleCallback ? window.requestIdleCallback(work, { timeout: 3000 }) : setTimeout(work, 50));

async function writePending() {
  const rows = [...pending.values()];
  pending.clear();
  for (const row of rows) {
    try {
      await withStore('copies', 'readwrite', (store) => store.put(row));
    } catch (error) {
      // The disk is full: make room, and let the next answer try again.
      if (error?.name === 'QuotaExceededError') await tidyCopies(KEEP_COUNT / 4).catch(() => {});
    }
  }
}

/** Kept when the browser has a moment, so that showing the page comes first. */
export function keepCopy(config, data) {
  const key = keyOf(config);
  if (!pending.size) whenIdle(writePending);
  pending.set(key, { key, data, savedAt: Date.now() });
}

export async function readCopy(config) {
  const key = keyOf(config);
  return pending.get(key) || (await withStore('copies', 'readonly', (store) => store.get(key)).catch(() => null)) || null;
}

/** On signing out: the next person must not see them. */
export function forgetCopies() {
  pending.clear();
  return withStore('copies', 'readwrite', (store) => store.clear()).catch(() => {});
}

/** Removes the oldest copies, without reading what is in them. */
export function tidyCopies(keep = KEEP_COUNT) {
  const oldest = Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000;
  return withStore('copies', 'readwrite', (store) => {
    const count = store.count();
    count.onsuccess = () => {
      let extra = count.result - keep;
      const cursor = store.index('savedAt').openKeyCursor();
      cursor.onsuccess = () => {
        const at = cursor.result;
        if (!at || (at.key >= oldest && extra <= 0)) return;
        store.delete(at.primaryKey);
        extra -= 1;
        at.continue();
      };
    };
    return count;
  });
}
