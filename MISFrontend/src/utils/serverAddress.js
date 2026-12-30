// The one place that decides which server the screens talk to.
// Addresses have no /api suffix: every request path already includes it.

// The old MIS. Only its own address, dash.sanjusk.in, may ever talk to it.
export const LIVE_SERVER = 'https://mis-both-p4e5.onrender.com';
// The new MIS (this repository).
export const TRIAL_SERVER = 'https://mis-core.onrender.com';

// The trial copy's own Vercel addresses: mis-core.vercel.app and its previews.
const TRIAL_SITE = /^mis-core(-[a-z0-9-]+)?\.vercel\.app$/;

const clean = (url) => String(url || '').replace(/\/+$/, '').replace(/\/api$/, '');

const isLocal = (hostname) => hostname === 'localhost' || hostname === '127.0.0.1';

/** Known sites always get their own server, whatever is set in Vercel. */
export function serverFor(hostname, env = {}) {
  if (isLocal(hostname)) return clean(env.VITE_API_LOCAL) || 'http://localhost:5000';
  if (hostname === 'dash.sanjusk.in') return LIVE_SERVER;
  if (TRIAL_SITE.test(hostname)) return TRIAL_SERVER;
  return clean(env.VITE_API_SERVER) || TRIAL_SERVER;
}

export const SERVER_URL = serverFor(window.location.hostname, import.meta.env);
export const IS_LOCALHOST = isLocal(window.location.hostname);
