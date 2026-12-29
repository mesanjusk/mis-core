// A trial copy runs on real data and real keys: nothing it does may reach a
// customer or change a live Drive file.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { installOutboundGuard } = require('../../src/utils/testMode');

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

test('Cloudinary uploads are refused', async () => {
  const { v2: cloudinary } = require('cloudinary');
  cloudinary.config({ cloud_name: 'c', api_key: 'k', api_secret: 's' });
  let error;
  try { await cloudinary.uploader.upload('data:image/png;base64,AAAA'); } catch (err) { error = err; }
  expect(JSON.stringify(error?.message || error?.error?.message || error?.code || String(error))).toMatch(/Test mode|TEST_MODE/);
});

test('no automatic job starts in test mode', () => {
  const index = fs.readFileSync(path.join(__dirname, '../../src/index.js'), 'utf8');
  const guard = index.indexOf('if (isTestMode())');
  expect(guard).toBeGreaterThan(-1);
  for (const job of ['initPrintSentSync()', 'initPrintSentWhatsAppSync()', 'initDesignIntake()', 'initDesignCoverage()',
    'initEarlyPrintFolders()', 'initClientFolderSync()', 'initTaskDigestScheduler()', 'initProofFollowupScheduler()',
    'initAttendanceReminderScheduler(', 'initSanjuskAttendancePoller()', 'initWebsiteOrderSync()', '  initInboundWebhookRetry()']) {
    expect(index.indexOf(job, guard)).toBeGreaterThan(guard);
  }
  expect(index.indexOf('installOutboundGuard()')).toBeLessThan(index.indexOf('require("./config/mongo")'));
});

test('a trial copy cannot start a Google connection, which would land on the live server', async () => {
  const { createState } = require('../../src/services/oauthStateService');
  process.env.TEST_MODE = 'true';
  try {
    await expect(createState({ purpose: 'x', user: { id: '1' } })).rejects.toThrow(/trial copy/);
  } finally { delete process.env.TEST_MODE; }
});
