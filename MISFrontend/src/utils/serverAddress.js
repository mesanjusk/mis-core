// The one place that decides which server the screens talk to.
// Addresses have no /api suffix: every request path already includes it.

// The server of this repository. The old MIS has its own repository, site and
// server, and nothing here talks to it.
export const MIS_SERVER = 'https://mis-core.onrender.com';

const clean = (url) => String(url || '').replace(/\/+$/, '').replace(/\/api$/, '');

const isLocal = (hostname) => hostname === 'localhost' || hostname === '127.0.0.1';

/** Every site uses the MIS server, whatever is set in Vercel. Only a local run can choose. */
export function serverFor(hostname, env = {}) {
  return isLocal(hostname) ? clean(env.VITE_API_LOCAL) || 'http://localhost:5000' : MIS_SERVER;
}

export const SERVER_URL = serverFor(window.location.hostname, import.meta.env);
export const IS_LOCALHOST = isLocal(window.location.hostname);
