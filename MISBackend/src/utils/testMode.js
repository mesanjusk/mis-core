/**
 * TEST_MODE=true is for a trial copy of the MIS running on copied live data.
 *
 * That copy holds the real WhatsApp key and Google Drive connection, so without
 * this it could message customers or move live design files. In test mode the
 * process refuses every outgoing call that changes something elsewhere (any
 * method but GET/HEAD/OPTIONS), except the few hosts below.
 *
 * Admin > Test and go live (services/goLiveService.js) opens single services while
 * testing: Google Drive, in folders of this MIS only, and WhatsApp, to the test
 * numbers only. Going live there ends test mode for good.
 */
const http = require('http');
const https = require('https');

// Signing in to Google with the stored token, Gemini reading a bill, and photos of
// items: sanjusk.in already shows the items of this database.
const ALLOWED_HOSTS = new Set(['oauth2.googleapis.com', 'generativelanguage.googleapis.com', 'api.cloudinary.com',
  // This server itself: an approved edit is sent to its own routes (routes/Approvals.js).
  '127.0.0.1']);
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const OPENED = { drive: 'www.googleapis.com', whatsapp: 'meta.sanjusk.in' };

// Set from the database when the server starts, and when it is changed.
const settings = { live: false, drive: false, whatsapp: false, testNumbers: [] };
const setTestSettings = (next) => Object.assign(settings, next);

/** This server was set up as the new MIS, whether it is live yet or not. */
const isNewMis = () => String(process.env.TEST_MODE || '').trim().toLowerCase() === 'true';
const isTestMode = () => isNewMis() && !settings.live;

const last10 = (value) => String(value || '').replace(/\D/g, '').slice(-10);

/** In test mode a WhatsApp message goes only to a test number. */
function assertTestNumber(phone) {
  if (!isTestMode()) return;
  const number = last10(phone);
  if (settings.whatsapp && number.length === 10 && settings.testNumbers.some((n) => last10(n) === number)) return;
  throw Object.assign(new Error('Test mode: this WhatsApp message was not sent, because the number is not one of the test numbers.'), { code: 'TEST_MODE_BLOCKED', statusCode: 409 });
}

function assertAllowed(method, host) {
  const verb = String(method || 'GET').toUpperCase();
  const name = String(host || '').toLowerCase().replace(/:\d+$/, '');
  if (settings.live || READ_METHODS.has(verb) || ALLOWED_HOSTS.has(name)) return;
  if (Object.keys(OPENED).some((service) => settings[service] && OPENED[service] === name)) return;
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

module.exports = { isTestMode, isNewMis, setTestSettings, assertTestNumber, assertAllowed, installOutboundGuard };
