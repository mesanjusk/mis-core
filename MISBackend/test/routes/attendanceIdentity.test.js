/**
 * Attendance is marked only by scanning the QR in the office (attendanceQr and
 * loginLinks tests). The routes that marked it from the MIS are gone for
 * everyone, and only an admin may see the staff's attendance.
 */
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../../src/repositories/users');
jest.mock('../../src/repositories/attendance');

const Users = require('../../src/repositories/users');
const Attendance = require('../../src/repositories/attendance');

process.env.ACCESS_TOKEN_SECRET = 'test-secret';
process.env.INTERNAL_API_KEY = 'device-key';

const app = express();
app.use(express.json());
app.use('/api/attendance', require('../../src/routes/Attendance'));
app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ message: err.message }));

const as = (userGroup) => {
  Users.findById.mockReturnValue({
    select: () => ({ lean: async () => ({ _id: 'u1', User_name: 'Ramesh', User_group: userGroup, Session_version: 0, Office_pc: true, permissions: {} }) }),
  });
  return `Bearer ${jwt.sign({ id: 'u1', sv: 0, scope: 'office_pc' }, process.env.ACCESS_TOKEN_SECRET)}`;
};

describe.each(['addAttendance', 'setAttendanceState'])('%s', (route) => {
  const body = { User_name: 'Ramesh', Type: 'In', Status: 'Present', Time: '09:30', State: 'Out' };

  test.each(['worker', 'manager', 'admin'])('is gone for a password login (%s)', async (group) => {
    const res = await request(app).post(`/api/attendance/${route}`).set('Authorization', as(group)).send(body);
    expect(res.status).toBe(404);
  });

  test('is gone for a device key', async () => {
    const res = await request(app).post(`/api/attendance/${route}`).set('x-internal-key', 'device-key').send(body);
    expect(res.status).toBe(401);
  });
});

test.each([['worker', 403], ['manager', 403], ['admin', 200]])('the attendance list for a %s answers %i', async (group, status) => {
  Attendance.find.mockReturnValue({ sort: async () => [] });
  const res = await request(app).get('/api/attendance/GetAttendanceList').set('Authorization', as(group));
  expect(res.status).toBe(status);
});
