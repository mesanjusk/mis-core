/** Attendance by the QR printed in the office. */
require('../helpers/mongoSetup');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../../src/services/unifiedWhatsAppService', () => ({ sendWhatsAppText: jest.fn().mockResolvedValue({}) }));

const Users = require('../../src/repositories/users');
const Attendance = require('../../src/repositories/attendance');
const service = require('../../src/services/attendanceQrService');

process.env.ACCESS_TOKEN_SECRET = 'test-secret';

const app = express();
app.use(express.json());
app.use('/api/attendance', require('../../src/routes/Attendance'));
app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ message: err.message }));

let mobile = 9000000000;
async function person(name, group = 'Office User') {
  mobile += 1;
  const user = await Users.create({ User_name: name, Password: 'x', Mobile_number: String(mobile), phone: String(mobile), User_group: group, Amount: 0 });
  return { user, token: jwt.sign({ id: String(user._id), sv: 0 }, process.env.ACCESS_TOKEN_SECRET) };
}
const post = (path, token, body = {}) =>
  request(app).post(`/api/attendance/qr/${path}`).set('Authorization', `Bearer ${token}`).send(body);

beforeAll(() => Attendance.init());

test('only an admin or owner sees or makes the QR', async () => {
  const staff = await person('Ramesh');
  const boss = await person('Boss', 'Admin User');
  expect((await post('code', staff.token)).status).toBe(403);
  expect((await request(app).get('/api/attendance/qr/code').set('Authorization', `Bearer ${staff.token}`)).status).toBe(403);
  const made = await post('code', boss.token);
  expect(made.body.code).toMatch(/^[0-9a-f]{32}$/);
  const read = await request(app).get('/api/attendance/qr/code').set('Authorization', `Bearer ${boss.token}`);
  expect(read.body.code).toBe(made.body.code);
});

test('a full day is marked for the signed-in person, whatever name is sent', async () => {
  const { user, token } = await person('Ramesh');
  const other = await person('Suresh');
  const code = await service.newCode();

  const start = await post('today', token, { code });
  expect(start.body).toMatchObject({ name: 'Ramesh', marks: [], next: ['In'] });

  const next = { In: ['Lunch Out', 'Out'], 'Lunch Out': ['Lunch In'], 'Lunch In': ['Out'], Out: [] };
  for (const type of Object.keys(next)) {
    const res = await post('mark', token, { code, type, User_name: 'Suresh' });
    expect(res.status).toBe(200);
    expect(res.body.next).toEqual(next[type]);
  }

  const row = await Attendance.findOne({ Employee_uuid: user.User_uuid }).lean();
  expect(row).toMatchObject({ source: 'qr', Status: 'Completed' });
  expect(row.User.map((e) => e.Type)).toEqual(['In', 'Lunch Out', 'Lunch In', 'Out']);
  expect(await Attendance.countDocuments({ Employee_uuid: other.user.User_uuid })).toBe(0);
});

test('a wrong, missing, or replaced code marks nothing', async () => {
  const { token } = await person('Ramesh');
  expect((await post('mark', token, { type: 'In' })).status).toBe(400); // no QR made yet
  const old = await service.newCode();
  await service.newCode();
  for (const code of [old, '', undefined, { $ne: '' }]) {
    expect((await post('mark', token, { code, type: 'In' })).status).toBe(400);
  }
  expect(await Attendance.countDocuments()).toBe(0);
});

test('signing in is required', async () => {
  const code = await service.newCode();
  expect((await request(app).post('/api/attendance/qr/mark').send({ code, type: 'In' })).status).toBe(401);
});

test('a double tap saves one mark', async () => {
  const code = await service.newCode();
  for (const type of ['In', 'Out']) {
    const results = await Promise.allSettled([1, 2, 3].map(() => service.mark({ code, employeeUuid: 'e1', type })));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected').every((r) => r.reason.status === 409)).toBe(true);
  }
  const rows = await Attendance.find({ Employee_uuid: 'e1' }).lean();
  expect(rows).toHaveLength(1);
  expect(rows[0].User.map((e) => e.Type)).toEqual(['In', 'Out']);
});

test('the time is India time from the server, also just after midnight', async () => {
  const code = await service.newCode();
  const morning = await service.mark({ code, employeeUuid: 'e1', type: 'In', now: new Date('2026-08-31T04:05:06Z') });
  expect(morning.marks).toEqual([{ Type: 'In', Time: '09:35:06' }]);
  const midnight = await service.mark({ code, employeeUuid: 'e2', type: 'In', now: new Date('2026-08-31T18:40:00Z') });
  expect(midnight.marks[0].Time).toBe('00:10:00');
});

test('a day started on WhatsApp continues by QR', async () => {
  const code = await service.newCode();
  const now = new Date('2026-08-31T08:00:00Z');
  await require('../../src/services/attendanceService').markAttendance({ employeeUuid: 'e1', time: '09:30 AM', source: 'whatsapp', createdAt: now });
  expect((await service.today({ code, employeeUuid: 'e1', now })).next).toEqual(['Lunch Out', 'Out']);
  await service.mark({ code, employeeUuid: 'e1', type: 'Out', now });
  expect(await Attendance.countDocuments()).toBe(1);
});
