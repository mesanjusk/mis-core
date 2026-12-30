/**
 * TEST_MODE=true is for a trial copy of the MIS running on copied live data.
 *
 * That copy holds the real WhatsApp key and Google Drive connection, so without
 * this it could message customers or move live design files. In test mode the
 * process refuses every outgoing call that changes something elsewhere (any
 * method but GET/HEAD/OPTIONS), except the few hosts below, and index.js starts no
 * automatic jobs.
 */
const http = require('http');
const https = require('https');

// Signing in to Google with the stored token, Gemini reading a bill, and photos of
// items: sanjusk.in already shows the items of this database.
const ALLOWED_HOSTS = new Set(['oauth2.googleapis.com', 'generativelanguage.googleapis.com', 'api.cloudinary.com',
  // This server itself: an approved edit is sent to its own routes (routes/Approvals.js).
  '127.0.0.1']);
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const isTestMode = () => String(process.env.TEST_MODE || '').trim().toLowerCase() === 'true';

function assertAllowed(method, host) {
  const verb = String(method || 'GET').toUpperCase();
  const name = String(host || '').toLowerCase().replace(/:\d+$/, '');
  if (READ_METHODS.has(verb) || ALLOWED_HOSTS.has(name)) return;
  const error = new Error(`Test mode: ${verb} to ${name || 'another service'} was not sent.`);
  error.code = 'TEST_MODE_BLOCKED';
  throw error;
}

function describeRequest(args) {
  const [first, second] = args;
  const isAddress = typeof first === 'string' || first instanceof URL;
  const options = (isAddress ? (typeof second === 'object' && second) : first) || {};
  const url = isAddress ? new URL(first) : null;
  return { method: options.method, host: options.hostname || options.host || url?.hostname };
}

/** Returns a function that takes the guard off again (used by the tests). */
function installOutboundGuard() {
  const undo = [];

  for (const protocol of [http, https]) {
    const request = protocol.request;
    protocol.request = function guardedRequest(...args) {
      const { method, host } = describeRequest(args);
      assertAllowed(method, host);
      return request.apply(this, args);
    };
    undo.push(() => { protocol.request = request; });
  }

  const nativeFetch = globalThis.fetch;
  if (nativeFetch) {
    globalThis.fetch = async (input, init = {}) => {
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
      assertAllowed(init.method || input.method, url.hostname);
      return nativeFetch(input, init);
    };
    undo.push(() => { globalThis.fetch = nativeFetch; });
  }

  return () => undo.forEach((restore) => restore());
}

module.exports = { isTestMode, assertAllowed, installOutboundGuard };
