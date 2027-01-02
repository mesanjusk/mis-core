/** The day's work: seen after starting, answered before ending, shown on the person's PC. */
require('../helpers/mongoSetup');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../../src/services/unifiedWhatsAppService', () => ({ sendWhatsAppText: jest.fn().mockResolvedValue({}) }));

// What the photo reader says.
const mockRead = jest.fn();
jest.mock('../../src/services/geminiOcrService', () => ({ ...jest.requireActual('../../src/services/geminiOcrService'), readDiaryPages: (...args) => mockRead(...args) }));

// The Design Board folders in Google Drive.
let mockFolders = {};
jest.mock('../../src/services/googleDriveOAuthService', () => ({
  ...jest.requireActual('../../src/services/googleDriveOAuthService'),
  getAuthorizedDriveClient: jest.fn(async () => ({ files: { list: async ({ q }) => {
    const parent = /'(.+?)' in parents/.exec(q)[1];
    if (!mockFolders) throw new Error('Drive is down');
    const files = parent === 'daily' ? Object.keys(mockFolders).map((name) => ({ id: name, name, mimeType: 'application/vnd.google-apps.folder' })) : mockFolders[parent].map(([id, name]) => ({ id, name, mimeType: 'image/cdr' }));
    return { data: { files } };
  } } })),
}));

const Users = require('../../src/repositories/users');
const Customers = require('../../src/repositories/customer');
const DesignFileLink = require('../../src/repositories/DesignFileLink');
const { forgetBoard } = require('../../src/services/designFiles/board');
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
  return { user, token, call: (method, path, body) => request(app)[method](`/api/${path}`).set('Authorization', `Bearer ${token}`).send(body) };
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

  const end = () => ramesh.call('post', 'attendance/qr/mark', { code, type: 'Out' });
  const answer = (id, body) => ramesh.call('post', 'attendance/qr/work', { code, id, ...body });
  expect((await ramesh.call('post', 'attendance/qr/work', { code: 'wrong', id: ids[1], done: true })).status).toBe(400);
  for (const bad of [{ done: false }, { done: false, reason: 'my own words' }, {}]) expect((await answer(ids[1], bad)).status).toBe(400);
  expect((await answer('task:unknown', { done: true })).status).toBe(409);

  // Done counts at once, and can be taken back the same day.
  const doneNow = (await answer(ids[1], { done: true })).body.work.find((w) => w.id === ids[1]);
  expect(doneNow).toMatchObject({ title: 'Call the vendor', answer: { done: true } });
  expect((await Usertasks.findById(call._id)).Status).toBe('Completed');
  await answer(ids[1], { done: false, reason: 'Waiting for customer' });
  expect((await Usertasks.findById(call._id)).Status).toBe('Pending');

  await answer(ids[1], { done: true });
  await answer(ids[0], { done: true });
  await answer(ids[2], { done: false, reason: 'Waiting for customer' });
  const early = await end();
  expect(early.status).toBe(409);
  expect(early.body.work).toHaveLength(4);
  expect(early.body.work.filter((w) => !w.answer).map((w) => w.id)).toEqual([ids[3]]);
  await answer(ids[3], { done: true });
  await answer(ids[3], { done: false, reason: 'Waiting for customer' });
  expect((await Orders.findById(mine._id).lean()).Status[1].Done_by).toBeUndefined();
  await answer(ids[3], { done: true });
  const ended = await end();
  expect(ended.status).toBe(200);
  expect(ended.body.next).toEqual([]);
  expect((await answer(ids[2], { done: true })).status).toBe(409);
  expect((await Usertasks.findById(bill._id)).Status).toBe('Pending');
  const saved = await Orders.findById(mine._id).lean();
  expect(saved.stage).toBe('print');
  expect(saved.Status[0].Done_by).toBeUndefined();
  expect(saved.Status[1].Done_by).toBe('Ramesh');
  const { Work } = await Attendance.findOne({ Employee_uuid: ramesh.user.User_uuid }).lean();
  expect(Work).toHaveLength(4);
  expect(Work.filter((w) => !w.Done).map((w) => [w.Title, w.Reason])).toEqual([['Make the bill', 'Waiting for customer']]);
});

test('work is given to a colleague for today, who finishes it; unfinished work is back tomorrow', async () => {
  const ramesh = await person('Ramesh', { scope: 'attendance', Fixed_tasks: ['Clean'] });
  const suresh = await person('Suresh', { scope: 'attendance', Fixed_tasks: ['Clean'] });
  const gone = await person('Gone', { scope: 'attendance' });
  const pc = await person('PC 1', { Office_pc: true, scope: 'office_pc', Pc_users: [suresh.user.User_uuid, ramesh.user.User_uuid] });
  await lists.add('pending-reasons', { name: 'Waiting for customer' });
  const [call, bill, mine] = [await task('Ramesh', 'Call the vendor'), await task('Ramesh', 'Make the bill'), await order('Ramesh')];
  const code = await newCode();
  const post = (who, path, body) => who.call('post', `attendance/qr/${path}`, { code, ...body });
  for (const type of ['In', 'Out']) await post(gone, 'mark', { type });
  const { people } = (await post(ramesh, 'mark', { type: 'In' })).body;
  expect(people).toEqual([{ uuid: suresh.user.User_uuid, name: 'Suresh', started: false }]);

  const ids = ['fixed:Clean', `task:${call._id}`, `task:${bill._id}`, `order:${mine._id}`];
  for (const to of [gone, ramesh, pc]) expect((await post(ramesh, 'work', { id: ids[1], to: to.user.User_uuid })).status).toBe(409);
  for (const id of ids) expect((await post(ramesh, 'work', { id, to: suresh.user.User_uuid })).status).toBe(200);

  const got = (await post(suresh, 'mark', { type: 'In' })).body.work;
  const theirs = ids.map((id) => `${id}@${ramesh.user.User_uuid}`);
  expect(got.map((w) => w.id).sort()).toEqual(['fixed:Clean', ...theirs].sort());
  expect(got.filter((w) => w.from === 'Ramesh')).toHaveLength(4);
  expect((await pc.call('get', 'attendance/pc-work')).body.result.map((p) => [p.name, p.work.length])).toEqual([['Ramesh', 0], ['Suresh', 5]]);
  expect((await post(suresh, 'work', { id: theirs[1], to: ramesh.user.User_uuid })).status).toBe(400);

  for (const i of [0, 1, 3]) await post(suresh, 'work', { id: theirs[i], done: true });
  await post(suresh, 'work', { id: theirs[2], done: false, reason: 'Waiting for customer' });
  expect((await Usertasks.findById(call._id)).Status).toBe('Completed');
  expect((await Orders.findById(mine._id).lean()).Status[0].Done_by).toBe('Suresh');

  const seen = (await post(ramesh, 'today')).body.work;
  expect(seen.find((w) => w.id === ids[1]).answer).toEqual({ done: true, reason: '', givenTo: 'Suresh' });
  expect(seen.find((w) => w.id === ids[2]).answer).toEqual({ done: false, reason: 'Waiting for customer', givenTo: 'Suresh' });
  expect((await post(ramesh, 'work', { id: ids[0], done: true })).status).toBe(409); // Suresh did it
  expect((await post(ramesh, 'mark', { type: 'Out' })).status).toBe(200);
  expect((await post(suresh, 'mark', { type: 'Out' })).status).toBe(409); // own task is open
  await post(suresh, 'work', { id: 'fixed:Clean', done: true });
  expect((await post(suresh, 'mark', { type: 'Out' })).status).toBe(200);

  await Attendance.updateMany({}, { $set: { Date: new Date(Date.now() - 3 * 86400000), Business_day: '2000-01-01' } });
  const { dayWork } = require('../../src/services/dayWorkService');
  expect((await dayWork(ramesh.user)).map((w) => w.id).sort()).toEqual(['fixed:Clean', ids[2]].sort());
  expect((await dayWork(suresh.user)).map((w) => w.id)).toEqual(['fixed:Clean']);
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

describe('the Design Board', () => {
  beforeEach(() => { process.env.DRIVE_DAILY_FOLDER_ID = 'daily'; forgetBoard(); });
  afterEach(() => { delete process.env.DRIVE_DAILY_FOLDER_ID; forgetBoard(); });
  const party = (Customer_name, more) => { n += 1; return Customers.create({ Customer_uuid: `p-${n}`, Customer_name, Customer_group: 'Account Payable', Mobile_number: String(9300000000 + n), Status: 'active', ...more }); };
  const assign = (driveFileId, p) => DesignFileLink.create({ driveFileId, assignedTo: p._id, assignedToType: 'vendor', assignedToName: p.Customer_name });

  test('designs assigned to a person are in their day; free ones are shown but do not hold up the day', async () => {
    mockFolders = { '1.New Design': [['f-mine', 'Asha card [Ramesh].cdr'], ['f-other', 'Other.cdr'], ['f-free', 'Free.cdr']], '5.Final': [['f-final', 'Final.cdr']] };
    const ramesh = await person('Ramesh', { scope: 'attendance' });
    const suresh = await person('Suresh', { scope: 'attendance' });
    // The same person in the accounts list, by mobile number; Suresh by name, and not a designer.
    const [me, him] = [await party('Ramesh Kumar', { Mobile_number: ramesh.user.Mobile_number, Capabilities: ['design'] }), await party('suresh')];
    await assign('f-mine', me);
    await assign('f-other', him);
    const viaParty = await order('Ramesh Kumar');
    const code = await newCode();
    const post = (who, path, body) => who.call('post', `attendance/qr/${path}`, { code, ...body });
    const list = (res) => res.body.work.map((w) => [w.id, Boolean(w.optional)]).sort();
    expect(list(await post(suresh, 'mark', { type: 'In' }))).toEqual([['design:f-other', false]]);
    const started = await post(ramesh, 'mark', { type: 'In' });
    expect(list(started)).toEqual([['design:f-free', true], ['design:f-mine', false], [`order:${viaParty._id}`, false]]);
    expect(started.body.work.find((w) => w.id === 'design:f-mine')).toMatchObject({ title: 'Asha card [Ramesh]', detail: 'New Design' });

    await post(ramesh, 'work', { id: `order:${viaParty._id}`, done: true });
    expect((await post(ramesh, 'mark', { type: 'Out' })).status).toBe(409);
    await post(ramesh, 'work', { id: 'design:f-mine', done: true });
    expect((await DesignFileLink.findOne({ driveFileId: 'f-mine' })).doneBy).toBe('Ramesh');
    expect((await post(ramesh, 'mark', { type: 'Out' })).status).toBe(200);
    const { Work } = await Attendance.findOne({ Employee_uuid: ramesh.user.User_uuid }).lean();
    expect(Work.map((w) => w.Kind).sort()).toEqual(['design', 'order']);
  });

  test('a free design someone finished is gone for the others; attendance works without Drive', async () => {
    mockFolders = { '2.Old Design': [['f-free', 'Free.cdr']] };
    const [ravi, asha] = [await person('Ravi', { scope: 'attendance', User_group: 'Designer' }), await person('Asha', { scope: 'attendance', User_group: 'Designer' })];
    const code = await newCode();
    const post = (who, path, body) => who.call('post', `attendance/qr/${path}`, { code, ...body });
    expect((await post(ravi, 'mark', { type: 'In' })).body.work).toHaveLength(1);
    await post(ravi, 'work', { id: 'design:f-free', done: true });
    expect((await post(asha, 'mark', { type: 'In' })).body.work).toEqual([]);
    mockFolders = null;
    forgetBoard();
    expect((await post(asha, 'mark', { type: 'Out' })).status).toBe(200);
  });
});

describe('the Day Book task', () => {
  const DiaryDraft = require('../../src/repositories/diaryDraft');
  const { officeToday } = require('../../src/services/diaryRows');
  const row = (party, amount, direction, book = 'cash') => ({ party, amount: String(amount), direction, book, mode: book, notes: '', time: '', checked: false, unsure: false });
  const setUp = async () => {
    await lists.add('fixed-tasks', { name: 'Day Book', dayBook: true });
    const code = await newCode();
    const start = async (name, tasks = ['Day Book']) => {
      const who = await person(name, { scope: 'attendance', Fixed_tasks: tasks });
      const post = (path, body) => who.call('post', `attendance/qr/${path}`, { code, ...body });
      const read = (id = 'fixed:Day Book') => request(app).post('/api/attendance/qr/daybook/read').set('Authorization', `Bearer ${who.token}`)
        .field('code', code).field('id', id).attach('file', Buffer.from('a'), { filename: 'p.jpg', contentType: 'image/jpeg' });
      return { ...who, post, read };
    };
    return { start };
  };

  test('the page is photographed, checked and saved as a draft; only then is the task complete', async () => {
    const { start } = await setUp();
    const ravi = await start('Ravi');
    const id = 'fixed:Day Book';
    expect((await ravi.read()).status).toBe(409); // the day is not started
    const begun = await ravi.post('mark', { type: 'In' });
    expect(begun.body.work).toEqual([expect.objectContaining({ id, photo: true })]);
    expect((await ravi.post('work', { id, done: true })).status).toBe(400);

    // The pen made a dot in 1515; the entries add up to exactly that.
    mockRead.mockResolvedValue({ date: officeToday(), opening_balance: '745', closing_balance: '15.15', entries: [row('HMV', 2000, 'in'), row('Prince Garage', 1230, 'out'), row('Katre Wedding', 13000, 'in', 'bank')] });
    const read = await ravi.read();
    expect(read.status).toBe(200);
    expect(read.body.result).toMatchObject({ opening_balance: 745, closing_balance: 1515, rows: [{ party: 'HMV' }, { party: 'Prince Garage' }, { book: 'bank' }] });
    expect(await DiaryDraft.countDocuments()).toBe(0);

    const page = read.body.result;
    expect((await ravi.post('daybook/save', { id, ...page, rows: [row('', 5, 'in')] })).status).toBe(400);
    expect((await ravi.post('daybook/save', { id, ...page, date: '2026-01-01' })).body.message).toMatch(/older than 7 days/);
    const saved = await ravi.post('daybook/save', { id, ...page });
    expect(saved.status).toBe(200);
    expect(saved.body.work[0].answer).toMatchObject({ done: true });
    const draft = await DiaryDraft.findOne().lean();
    expect(draft).toMatchObject({ status: 'draft', uploaded_by: 'Ravi', opening_balance: 745, closing_balance: 1515 });
    expect(draft.entries).toHaveLength(3);

    // Sent again with one more line: only that line is added.
    const more = await ravi.post('daybook/save', { id, ...page, rows: [...page.rows, row('Tea', 20, 'out')], closing_balance: 1495 });
    expect(more.body.message).toBe('1 entries saved; 3 were there already and were left out.');
    expect((await DiaryDraft.findOne().lean()).entries).toHaveLength(4);
    expect((await ravi.post('mark', { type: 'Out' })).status).toBe(200);
    expect((await ravi.post('daybook/save', { id, ...page })).status).toBe(409); // the day has ended
  });

  test('only the person who has the task can send a page; a reader that fails says so', async () => {
    const { start } = await setUp();
    await lists.add('fixed-tasks', { name: 'Clean' });
    const [ravi, asha] = [await start('Ravi'), await start('Asha', ['Clean'])];
    await ravi.post('mark', { type: 'In' });
    await asha.post('mark', { type: 'In' });
    mockRead.mockClear();
    for (const id of ['fixed:Day Book', 'fixed:Clean']) expect((await asha.read(id)).status).toBe(409);
    expect(mockRead).not.toHaveBeenCalled();
    await ravi.post('work', { id: 'fixed:Day Book', to: asha.user.User_uuid });
    expect((await ravi.read()).status).toBe(409); // given away
    const theirs = `fixed:Day Book@${ravi.user.User_uuid}`;
    mockRead.mockRejectedValueOnce(new Error('down'));
    const failed = await asha.read(theirs);
    expect([failed.status, failed.body.message]).toEqual([502, expect.stringMatching(/mark the task as pending/)]);
    expect((await asha.call('get', 'users/GetUserList')).status).toBe(403); // still attendance only
  });
});
