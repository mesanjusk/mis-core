// A trial copy runs on real data and real keys: nothing it does may reach a
// customer or change a live Drive file.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { assertAllowed, assertTestNumber, installOutboundGuard, isTestMode, setTestSettings } = require('../../src/utils/testMode');

const blocked = { code: 'TEST_MODE_BLOCKED' };

let removeGuard;
beforeAll(() => { removeGuard = installOutboundGuard(); });
afterAll(() => removeGuard());

test('axios (WhatsApp sends) is refused', async () => {
  const axios = require('axios');
  await expect(axios.post('https://whatsapp.example.com/send', { to: '1' })).rejects.toMatchObject(blocked);
});

test('fetch is refused', async () => {
  await expect(fetch('https://whatsapp.example.com/send', { method: 'POST' })).rejects.toMatchObject(blocked);
});

// Jest cannot load the Google client's HTTP layer, so this runs in plain Node.
test('Google Drive and Gmail changes are refused', () => {
  const script = `
    require('./src/utils/testMode').installOutboundGuard();
    const { google } = require('googleapis');
    const auth = new google.auth.OAuth2();
    auth.setCredentials({ access_token: 'x', expiry_date: Date.now() + 3600000 });
    const report = (call) => call.then(() => console.log('SENT'), (err) => console.log(err.message));
    report(google.drive({ version: 'v3', auth }).files.update({ fileId: 'f', requestBody: { name: 'n' } }));
    report(google.gmail({ version: 'v1', auth }).users.messages.send({ userId: 'me', requestBody: { raw: '' } }));
  `;
  const output = execFileSync(process.execPath, ['-e', script], { cwd: path.join(__dirname, '../..'), encoding: 'utf8' });
  expect(output.match(/Test mode:/g)).toHaveLength(2);
  expect(output).not.toContain('SENT');
}, 30_000);

test('item photos can be uploaded; look-alike and message hosts cannot', () => {
  expect(() => assertAllowed('POST', 'api.cloudinary.com')).not.toThrow();
  for (const host of ['api.cloudinary.com.example.com', 'graph.facebook.com', 'www.googleapis.com']) {
    expect(() => assertAllowed('POST', host)).toThrow('Test mode');
  }
});

test('jobs that message people or change Drive start only when that service is on', () => {
  const index = fs.readFileSync(path.join(__dirname, '../../src/index.js'), 'utf8');
  const part = (from, to) => index.slice(index.indexOf(from), index.indexOf(to, index.indexOf(from)));
  const jobs = {
    [part('once("drive", live || drive', '\n  });')]: ['initDesignIntake()', 'initDesignCoverage()', 'initEarlyPrintFolders()', 'initClientFolderSync()'],
    [part('once("whatsapp", live || whatsapp', '\n  });')]: ['initTaskDigestScheduler()', 'initProofFollowupScheduler()', 'initAttendanceReminderScheduler(', 'initSanjuskAttendancePoller()', 'initInboundWebhookRetry()'],
    [part('once("live", live,', '\n  });')]: ['initPrintSentSync()', 'initPrintSentWhatsAppSync()'],
  };
  for (const [block, names] of Object.entries(jobs)) for (const name of names) expect(block).toContain(name);
  expect(index.indexOf('installOutboundGuard()')).toBeLessThan(index.indexOf('require("./config/mongo")'));
});

test('a service that is switched on opens its own host only, and WhatsApp only test numbers', () => {
  process.env.TEST_MODE = 'true';
  try {
    expect(() => assertTestNumber('9000000001')).toThrow('Test mode');
    setTestSettings({ whatsapp: true, testNumbers: ['9000000001'] });
    expect(() => assertAllowed('POST', 'meta.sanjusk.in')).not.toThrow();
    expect(() => assertAllowed('POST', 'www.googleapis.com')).toThrow('Test mode');
    expect(() => assertTestNumber('+91 90000 00001')).not.toThrow();
    for (const phone of ['9000000002', '', undefined]) expect(() => assertTestNumber(phone)).toThrow('Test mode');
    expect(isTestMode()).toBe(true);
    setTestSettings({ live: true });
    expect(isTestMode()).toBe(false);
    expect(() => assertTestNumber('9000000002')).not.toThrow();
  } finally {
    setTestSettings({ live: false, whatsapp: false, testNumbers: [] });
    delete process.env.TEST_MODE;
  }
});

test('a trial copy cannot start a Google connection, which would land on the live server', async () => {
  const { createState } = require('../../src/services/oauthStateService');
  process.env.TEST_MODE = 'true';
  try {
    await expect(createState({ purpose: 'x', user: { id: '1' } })).rejects.toThrow(/trial copy/);
  } finally { delete process.env.TEST_MODE; }
});
