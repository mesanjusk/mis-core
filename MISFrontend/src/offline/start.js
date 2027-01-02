// Watches the connection, sends what waits, and fetches ahead what the entry
// pages need, so that they open without internet on any day.
import toast from 'react-hot-toast';
import axios, { clearApiCache } from '../apiClient.js';
import { DATA_CHANGED } from '../utils/dataChanged';
import { SERVER_URL } from '../utils/serverAddress';
import { isAttendanceOnly, sessionUserId } from '../utils/authStorage';
import { readCopy, tidyCopies } from './copies';
import { countOutbox, sendOutbox } from './outbox';
import { offlineState, onOfflineState, setOfflineState } from './status';

const LOOK_AGAIN_MS = 20_000;
const AHEAD_AFTER_MS = 15_000;
const AHEAD_EVERY_MS = 30 * 60 * 1000;

// Exactly as the pages ask for them.
const AHEAD = [
  '/api/customers/GetCustomersList', '/api/items/GetItemList', '/api/itemgroup/GetItemgroupList',
  '/api/taskgroup/GetTaskgroupList', '/api/users/GetUserList', '/api/vendors/masters',
  '/api/item-prices/billing', '/api/accounts', '/api/orders/GetOrderList?page=1&limit=200',
  '/api/orders/enquiries', '/api/usertasks/GetUsertaskList',
];

export async function sendNow() {
  if (!sessionUserId() || !offlineState().online) return;
  const sent = await sendOutbox((config) => axios(config));
  await countOutbox(); // another tab may have sent them
  if (sent) toast.success(sent === 1 ? 'The entry made without internet is saved now.' : `${sent} entries made without internet are saved now.`, { duration: 6000 });
  if (offlineState().refused) toast.error('An entry made without internet was not accepted. Open it in the bar on top.', { id: 'refused', duration: 8000 });
}

/** Asks the server itself: a browser says "online" on any Wi-Fi, also without internet. */
async function look() {
  try {
    const answer = await fetch(`${SERVER_URL}/`, { cache: 'no-store', signal: AbortSignal.timeout(60_000) });
    if (answer.ok) setOfflineState({ online: true });
  } catch { /* still away */ }
}

async function fetchAhead() {
  if (!sessionUserId() || isAttendanceOnly() || document.hidden) return;
  for (const url of AHEAD) {
    if (!offlineState().online) return;
    const copy = await readCopy({ url });
    // One at a time, and only what is old, to leave the server to people.
    if (!copy || Date.now() - copy.savedAt > AHEAD_EVERY_MS) await axios.get(url, { cache: false }).catch(() => {});
  }
}

export function startOffline() {
  if (!('indexedDB' in window)) return;
  // The queue used before had no save keys, so sending it now could save things twice.
  indexedDB.deleteDatabase('offline-db');

  let wasOnline = offlineState().online;
  onOfflineState(() => {
    const { online } = offlineState();
    if (online === wasOnline) return;
    wasOnline = online;
    if (!online) {
      // Perhaps only the server was starting again.
      if (navigator.onLine) setTimeout(look, 3000);
      return;
    }
    clearApiCache();
    window.dispatchEvent(new Event(DATA_CHANGED));
    sendNow();
  });
  window.addEventListener('offline', () => setOfflineState({ online: false }));
  window.addEventListener('online', look);

  countOutbox().then(sendNow);
  setInterval(() => {
    const { online, waiting } = offlineState();
    if (!online) look();
    else if (waiting) sendNow();
  }, LOOK_AGAIN_MS);

  setTimeout(() => { tidyCopies().catch(() => {}); fetchAhead(); }, AHEAD_AFTER_MS);
  setInterval(fetchAhead, AHEAD_EVERY_MS / 2);
}

