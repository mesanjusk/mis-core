/** One-time login links, and the login a QR scan keeps alive. */
require('../helpers/mongoSetup');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../../src/services/unifiedWhatsAppService', () => ({ sendWhatsAppText: jest.fn().mockResolvedValue({}) }));

const Users = require('../../src/repositories/users');
const { AppSetting } = require('../../src/repositories/appSetting');
const { newCode } = require('../../src/services/attendanceQrService');
const { errorHandler } = require('../../src/middleware/errorHandler');

process.env.ACCESS_TOKEN_SECRET = 'test-secret';

const app = express();
app.use(express.json());
app.use('/api/users', require('../../src/routes/Users'));
app.use('/api/attendance', require('../../src/routes/Attendance'));
app.use(errorHandler);

let mobile = 9100000000;
async function person(name, group = 'Office User') {
  mobile += 1;
  const user = await Users.create({ User_name: name, Password: 'x', Mobile_number: String(mobile), phone: String(mobile), User_group: group, Amount: 0 });
  return { user, token: jwt.sign({ id: String(user._id), sv: 0 }, process.env.ACCESS_TOKEN_SECRET) };
}
const make = (token, ...users) => request(app).post('/api/users/login-links')
  .set('Authorization', `Bearer ${token}`).send({ userUuids: users.map((u) => u.User_uuid) });
const open = (token) => request(app).post('/api/users/login-link').send({ token });

test('a link signs its own person in for attendance only, once', async () => {
  const boss = await person('Boss', 'Admin User');
  const ramesh = await person('Ramesh');
  const suresh = await person('Suresh');
  const made = await make(boss.token, ramesh.user, suresh.user);
  expect(made.body.links.map((l) => l.name).sort()).toEqual(['Ramesh', 'Suresh']);
  const link = made.body.links.find((l) => l.name === 'Ramesh');

  const answers = await Promise.all([open(link.token), open(link.token)]);
  expect(answers.map((r) => r.status).sort()).toEqual([200, 400]);
  const { body } = answers.find((r) => r.status === 200);
  expect(body).toMatchObject({ userName: 'Ramesh', groupName: 'Office User' });

  const code = await newCode();
  const as = (method, path) => request(app)[method](path).set('Authorization', `Bearer ${body.token}`);
  expect((await as('post', '/api/attendance/qr/today').send({ code })).body.name).toBe('Ramesh');
  expect((await as('post', '/api/attendance/qr/mark').send({ code, type: 'In' })).body.marks).toHaveLength(1);
  expect((await as('get', `/api/users/${ramesh.user._id}`)).status).toBe(403);
  expect((await as('get', '/api/attendance/GetAttendanceList')).status).toBe(403);
  expect((await as('post', '/api/attendance/addAttendance').send({})).status).toBe(403);
});

test('a link of the admin gives no admin rights', async () => {
  const boss = await person('Boss', 'Admin User');
  const { token } = (await make(boss.token, boss.user)).body.links[0];
  const { body } = await open(token);
  expect((await make(body.token, boss.user)).status).toBe(403);
  const qr = await request(app).get('/api/attendance/qr/code').set('Authorization', `Bearer ${body.token}`);
  expect(qr.status).toBe(403);
});

test('the link itself is never stored or shown', async () => {
  const boss = await person('Boss', 'Admin User');
  const ramesh = await person('Ramesh');
  const { token } = (await make(boss.token, ramesh.user)).body.links[0];
  const raw = await Users.collection.findOne({ User_name: 'Ramesh' });
  expect(raw.Login_link.hash).toMatch(/^[0-9a-f]{64}$/);
  expect(JSON.stringify(raw)).not.toContain(token);
  const list = await request(app).get('/api/users/GetUserList').set('Authorization', `Bearer ${boss.token}`);
  expect(list.body.result).toHaveLength(2);
  expect(JSON.stringify(list.body)).not.toContain('Login_link');
});

test('staff cannot make links, nor an admin who is not the super admin', async () => {
  const boss = await person('Boss', 'Admin User');
  const admin = await person('Second', 'Admin User');
  const staff = await person('Ramesh');
  await AppSetting.upsertSetting({ key: 'edit_approval', value: { on: true, superAdmins: [String(boss.user._id)] } });
  expect((await make(staff.token, boss.user)).status).toBe(403);
  expect((await make(admin.token, boss.user)).status).toBe(403);
  expect((await make(boss.token, staff.user)).status).toBe(200);
});

test('an expired, replaced or cancelled link is refused', async () => {
  const boss = await person('Boss', 'Admin User');
  const { user } = await person('Ramesh');
  const link = async () => (await make(boss.token, user)).body.links[0].token;

  const replaced = await link();
  const expired = await link();
  expect((await open(replaced)).status).toBe(400);
  await Users.updateOne({ _id: user._id }, { $set: { 'Login_link.expires_at': new Date(Date.now() - 1000) } });
  expect((await open(expired)).status).toBe(400);

  const cancelled = await link();
  await Users.updateOne({ _id: user._id }, { $inc: { Session_version: 1 } });
  expect((await open(cancelled)).status).toBe(400);
  expect((await open({ $ne: '' })).status).toBe(400);
});

test('a scan renews a login older than a day, and only then', async () => {
  const { user, token } = await person('Ramesh');
  const code = await newCode();
  const scan = (t) => request(app).post('/api/attendance/qr/today').set('Authorization', `Bearer ${t}`).send({ code });
  expect((await scan(token)).body.token).toBeUndefined();

  const iat = Math.floor(Date.now() / 1000) - 2 * 24 * 60 * 60;
  const older = jwt.sign({ id: String(user._id), sv: 0, iat }, process.env.ACCESS_TOKEN_SECRET);
  const renewed = (await scan(older)).body.token;
  expect(jwt.decode(renewed).exp).toBeGreaterThan(Date.now() / 1000 + 29 * 24 * 60 * 60);
  expect((await scan(renewed)).status).toBe(200);
  expect(jwt.decode(renewed).scope).toBeUndefined();

  const limited = jwt.sign({ id: String(user._id), sv: 0, iat, scope: 'attendance' }, process.env.ACCESS_TOKEN_SECRET);
  expect(jwt.decode((await scan(limited)).body.token).scope).toBe('attendance');
});

test('a password given on the scan page opens attendance only', async () => {
  const { user } = await person('Ramesh');
  const signIn = (extra) => request(app).post('/api/users/login').send({ User_name: 'Ramesh', Password: 'x', ...extra });
  const list = (token) => request(app).get(`/api/users/${user._id}`).set('Authorization', `Bearer ${token}`);
  expect((await list((await signIn({ attendanceOnly: true })).body.token)).status).toBe(403);
  expect((await list((await signIn({})).body.token)).status).toBe(200);
});
