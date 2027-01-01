/** The day's work: seen after starting, answered before ending, shown on the person's PC. */
require('../helpers/mongoSetup');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../../src/services/unifiedWhatsAppService', () => ({ sendWhatsAppText: jest.fn().mockResolvedValue({}) }));

const Users = require('../../src/repositories/users');
const Orders = require('../../src/repositories/order');
const Usertasks = require('../../src/repositories/usertask');
const Attendance = require('../../src/repositories/attendance');
const lists = require('../../src/services/masterListsService');
const { newCode } = require('../../src/services/attendanceQrService');
const { assignOrderToUser } = require('../../src/services/orderTaskService');
const { errorHandler } = require('../../src/middleware/errorHandler');

process.env.ACCESS_TOKEN_SECRET = 'test-secret';

const app = express();
app.use(express.json());
app.use('/api/users', require('../../src/routes/Users'));
app.use('/api/attendance', require('../../src/routes/Attendance'));
app.use(errorHandler);

let n = 0;
async function person(User_name, { scope, ...more } = {}) {
  n += 1;
  const user = await Users.create({ User_name, Password: 'x', Mobile_number: String(9200000000 + n), phone: String(9200000000 + n), User_group: 'Office User', Amount: 0, ...more });
  const token = jwt.sign({ id: String(user._id), sv: 0, ...(scope ? { scope } : {}) }, process.env.ACCESS_TOKEN_SECRET);
  return { user, call: (method, path, body) => request(app)[method](`/api/${path}`).set('Authorization', `Bearer ${token}`).send(body) };
}
const task = (User, Usertask_name, Status = 'Pending') => {
  n += 1;
  return Usertasks.create({ Usertask_Number: n, User, Usertask_name, Status, Remark: '-', Date: new Date(), Time: '10:00', Deadline: new Date() });
};
const order = (...assigned) => {
  n += 1;
  return Orders.create({
    Order_uuid: `o-${n}`, Order_Number: n, Customer_uuid: 'c1', stage: 'print', Items: [],
    Status: assigned.map((Assigned, i) => ({ Task: 'Print', Assigned, Delivery_Date: new Date(), Status_number: i + 1, CreatedAt: new Date() })),
  });
};

test('a day ends only when every task is answered, and the answers are carried over', async () => {
  const boss = await person('Boss', { User_group: 'Admin User' });
  const ramesh = await person('Ramesh', { scope: 'attendance' });
  await lists.add('fixed-tasks', { name: 'Clean the machine' });
  await lists.add('pending-reasons', { name: 'Waiting for customer' });
  expect((await boss.call('post', `users/fixed-tasks/${ramesh.user.User_uuid}`, { tasks: ['Clean the machine'] })).status).toBe(200);
  expect((await boss.call('post', `users/fixed-tasks/${ramesh.user.User_uuid}`, { tasks: ['Unknown'] })).status).toBe(400);
  const [call, bill] = [await task('Ramesh', 'Call the vendor'), await task('Ramesh', 'Make the bill')];
  await task('Ramesh', 'Old work', 'Completed');
  await task('Suresh', 'Not his');
  const mine = await order('Suresh', 'Ramesh');
  await order('Ramesh', 'Suresh'); // moved on to someone else

  const code = await newCode();
  const before = await ramesh.call('post', 'attendance/qr/today', { code });
  expect(before.body.work).toBeUndefined();
  const started = (await ramesh.call('post', 'attendance/qr/mark', { code, type: 'In' })).body;
  const ids = [`fixed:Clean the machine`, `task:${call._id}`, `task:${bill._id}`, `order:${mine._id}`];
  expect(started.work.map((w) => w.id).sort()).toEqual([...ids].sort());
  expect(started.reasons).toEqual(['Waiting for customer']);

  const end = (work) => ramesh.call('post', 'attendance/qr/mark', { code, type: 'Out', work });
  const answers = [
    { id: ids[0], done: true }, { id: ids[1], done: true },
    { id: ids[2], done: false, reason: 'Waiting for customer' }, { id: ids[3], done: true },
  ];
  for (const bad of [undefined, answers.slice(1), answers.map((a) => (a.done ? a : { ...a, reason: 'my own words' })), answers.map((a) => (a.done ? a : { id: a.id, done: false }))]) {
    const res = await end(bad);
    expect(res.status).toBe(409);
    expect(res.body.work).toHaveLength(4);
  }
  expect((await Usertasks.findById(call._id)).Status).toBe('Pending');

  const ended = await end(answers);
  expect(ended.status).toBe(200);
  expect(ended.body.next).toEqual([]);
  expect((await Usertasks.findById(call._id)).Status).toBe('Completed');
  expect((await Usertasks.findById(bill._id)).Status).toBe('Pending');
  const saved = await Orders.findById(mine._id).lean();
  expect(saved.stage).toBe('print');
  expect(saved.Status[0].Done_by).toBeUndefined();
  expect(saved.Status[1].Done_by).toBe('Ramesh');
  const { Work } = await Attendance.findOne({ Employee_uuid: ramesh.user.User_uuid }).lean();
  expect(Work.map((w) => [w.Title.includes('bill'), w.Done, w.Reason]).filter((w) => !w[1])).toEqual([[true, false, 'Waiting for customer']]);
});

test('a person without work ends the day as before, and a finished order given again is open again', async () => {
  const ramesh = await person('Ramesh', { scope: 'attendance' });
  const code = await newCode();
  expect((await ramesh.call('post', 'attendance/qr/mark', { code, type: 'In' })).body.work).toEqual([]);
  expect((await ramesh.call('post', 'attendance/qr/mark', { code, type: 'Out' })).status).toBe(200);

  const { openWork } = require('../../src/services/dayWorkService');
  const o = await order('Ramesh');
  await Orders.updateOne({ _id: o._id }, { $set: { 'Status.0.Done_at': new Date(), 'Status.0.Done_by': 'Ramesh' } });
  expect(await openWork(ramesh.user)).toEqual([]);
  await assignOrderToUser({ orderId: String(o._id), userId: String(ramesh.user._id) });
  expect(await openWork(ramesh.user)).toHaveLength(1);
});

test('a PC shows the work of its own people only', async () => {
  const boss = await person('Boss', { User_group: 'Admin User' });
  const pc = await person('PC 1', { Office_pc: true, scope: 'office_pc' });
  const [ramesh, suresh] = [await person('Ramesh'), await person('Suresh')];
  await task('Ramesh', 'Call the vendor');
  await task('Suresh', 'Other');
  const people = (userUuids, who = boss) => who.call('post', `users/office-pcs/${pc.user.User_uuid}/people`, { userUuids });
  expect((await people([ramesh.user.User_uuid], pc)).status).toBe(403);
  expect((await people([pc.user.User_uuid])).status).toBe(400);
  expect((await people([ramesh.user.User_uuid])).status).toBe(200);
  const { result } = (await pc.call('get', 'attendance/pc-work')).body;
  expect(result.map((p) => [p.name, p.day, p.work.map((w) => w.title)])).toEqual([['Ramesh', '', ['Call the vendor']]]);
  expect((await people([ramesh.user.User_uuid, suresh.user.User_uuid])).status).toBe(200);
  expect((await pc.call('get', 'attendance/pc-work')).body.result).toHaveLength(2);
  expect((await boss.call('get', 'attendance/pc-work')).body.result).toEqual([]);
});

test('the reasons are filled once; a deleted one stays away', async () => {
  await lists.prepareMasterLists();
  const { rows } = await lists.read('pending-reasons');
  expect(rows.length).toBeGreaterThan(3);
  await lists.remove('pending-reasons', rows[0].id);
  await lists.prepareMasterLists();
  expect((await lists.read('pending-reasons')).rows).toHaveLength(rows.length - 1);
});
