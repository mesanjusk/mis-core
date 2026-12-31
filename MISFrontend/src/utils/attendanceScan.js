import { ROUTES } from '../constants/routes';

// Remembers a scan through the login page. Router state is not enough: when an
// old session is refused, the browser loads /login afresh and loses it.
const KEY = 'mis_attendance_scan';
const MAX_AGE_MS = 10 * 60 * 1000;

export const scanPathFor = (code) => `${ROUTES.ATTENDANCE_SCAN}?code=${encodeURIComponent(code)}`;

export const rememberScan = (code) =>
  sessionStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() }));

export const forgetScan = () => sessionStorage.removeItem(KEY);

/** The scan page to return to after login, or '' when there is none. */
export function pendingScan() {
  try {
    const { code, at } = JSON.parse(sessionStorage.getItem(KEY)) || {};
    return code && Date.now() - at < MAX_AGE_MS ? scanPathFor(code) : '';
  } catch {
    return '';
  }
}
