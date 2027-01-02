// Whether the MIS server can be reached, and what waits for it. The bar on top of
// every page shows it (OfflineBar.jsx).
import { useSyncExternalStore } from 'react';

let state = {
  online: typeof navigator === 'undefined' || navigator.onLine !== false,
  // Time of the oldest saved copy on screen. Kept until the page is loaded again.
  showingSince: null,
  waiting: 0, // entries to send
  refused: 0, // entries the server did not accept
  sending: false,
};
const listeners = new Set();

export const offlineState = () => state;

export function setOfflineState(changes) {
  if (Object.entries(changes).every(([key, value]) => state[key] === value)) return;
  state = { ...state, ...changes };
  listeners.forEach((listener) => listener());
}

export function onOfflineState(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useOfflineState = () => useSyncExternalStore(onOfflineState, offlineState);

// A page reads its lists again every two minutes, so a copy this new is not old.
const STILL_FRESH_MS = 2 * 60 * 1000;

export function copyShown(savedAt) {
  if (Date.now() - savedAt < STILL_FRESH_MS) return;
  setOfflineState({ showingSince: Math.min(savedAt, state.showingSince || savedAt) });
}
