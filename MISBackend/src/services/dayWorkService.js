// The work of a person for the day: their orders, the tasks given to them and
// their fixed daily tasks. They see it on their phone after starting the day, and
// must answer each one, done or pending with a reason, before ending it. An office
// PC shows the work of the people who sit at it.
const Users = require('../repositories/users');
const Orders = require('../repositories/order');
const Usertasks = require('../repositories/usertask');
const Attendance = require('../repositories/attendance');
const ListEntry = require('../repositories/listEntry');
const { getOpenOrdersOf } = require('./orderTaskService');
const { orderLabel } = require('../utils/orderNumbers');
const { businessDayKey } = require('../utils/businessDay');
const { PENDING_REASONS } = require('../constants/masterLists');

const refuse = (status, message, more) => Object.assign(new Error(message), { status, ...more });
const FINISHED = /^\s*(done|completed|closed|cancelled|canceled)\s*$/i;

/** Names a task may carry for this person: older ones were saved with the mobile number. */
const namesOf = (user) => {
  const mobile = String(user.Mobile_number || '').replace(/\D/g, '');
  return [user.User_name, ...(mobile.length >= 10 ? [mobile] : [])];
};

/** Everything still open for this person. */
async function openWork(user) {
  const [orders, tasks] = await Promise.all([
    getOpenOrdersOf(user.User_name),
    Usertasks.find({ User: { $in: namesOf(user) }, Status: { $not: FINISHED } }).sort({ Deadline: 1 }).lean(),
  ]);
  const now = Date.now();
  return [
    ...(user.Fixed_tasks || []).map((name) => ({ id: `fixed:${name}`, kind: 'fixed', title: name, detail: '', due: null, late: false })),
    ...tasks.filter((t) => t.Usertask_name).map((t) => ({
      id: `task:${t._id}`, kind: 'task', title: t.Usertask_name, detail: t.Remark || '', due: t.Deadline || null,
      late: Boolean(t.Deadline) && businessDayKey(t.Deadline) < businessDayKey(new Date(now)),
    })),
    // A part already finished waits for the office to move the order on.
    ...orders.filter((o) => !o.latestStatusTask.Done_at).map((o) => ({
      id: `order:${o._id}`, kind: 'order', title: [orderLabel(o), o.customerName].filter(Boolean).join(' · ') || 'Order',
      detail: [o.latestStatusTask.Task, o.orderNote].filter(Boolean).join(' · '), due: o.dueDate || null, late: o.overdue,
    })),
  ];
}

/** The reasons to choose from, kept by the admin in Master Lists. */
async function pendingReasons() {
  const saved = await ListEntry.find({ list: 'pending-reasons' }).sort({ name: 1 }).lean();
  return saved.length ? saved.map((r) => r.name) : PENDING_REASONS;
}

// ---------- Today's answers ----------
// Each answer is kept at once with the day's attendance. Work given to a colleague
// is theirs for today only: both see it, and what is not finished is back with its
// owner tomorrow. Its id on the colleague's side names the owner: "task:1@<owner>".
const today = (filter) => Attendance.find({ Date: businessDayKey(), ...filter }).select('Employee_uuid User Work').lean();
const hasEnded = (day) => Boolean(day?.User.some((mark) => mark.Type === 'Out'));
const mongoId = (row) => row.Ref.slice(row.Kind.length + 1).split('@')[0];

/** The person's whole day: open work, what colleagues gave them, and what they finished, each with its answer. */
async function dayWork(user) {
  const me = user.User_uuid;
  const [[mine], givers, open] = await Promise.all([today({ Employee_uuid: me }), today({ 'Work.Given_to': me }), openWork(user)]);
  const rows = mine?.Work || [];

  const owners = await Users.find({ User_uuid: { $in: givers.map((g) => g.Employee_uuid) } }).select('User_uuid User_name Mobile_number Fixed_tasks').lean();
  const received = (await Promise.all(owners.map(async (owner) => {
    const given = new Set(givers.find((g) => g.Employee_uuid === owner.User_uuid).Work.filter((r) => r.Given_to === me).map((r) => r.Ref));
    return (await openWork(owner)).filter((item) => given.has(item.id)).map((item) => ({ ...item, id: `${item.id}@${owner.User_uuid}`, from: owner.User_name }));
  }))).flat();

  const helpers = await today({ Employee_uuid: { $in: rows.map((r) => r.Given_to).filter(Boolean) } });
  const answerOf = (row) => {
    if (!row.Given_to) return { done: row.Done, reason: row.Reason || '' };
    const theirs = helpers.find((h) => h.Employee_uuid === row.Given_to)?.Work?.find((r) => r.Ref === `${row.Ref}@${me}`);
    return { done: Boolean(theirs?.Done), reason: theirs?.Reason || '', givenTo: row.Given_name };
  };
  const answers = new Map(rows.map((row) => [row.Ref, answerOf(row)]));
  const items = [...open, ...received].map((item) => {
    const answer = answers.get(item.id);
    // A finished task or order that is open again was given again, so it is asked again.
    return answer && !(answer.done && item.kind !== 'fixed') ? { ...item, answer } : item;
  });
  const listed = new Set(items.map((item) => item.id));
  const finished = rows.filter((row) => !listed.has(row.Ref) && answers.get(row.Ref).done)
    .map((row) => ({ id: row.Ref, kind: row.Kind, title: row.Title, detail: '', due: null, late: false, answer: answers.get(row.Ref) }));
  return [...items, ...finished];
}

/** What is still to be done by this person. */
const toDo = (items) => items.filter((item) => !item.answer?.done && !item.answer?.givenTo);

/** The colleagues work can be given to today. */
async function colleagues(user) {
  const [people, days] = await Promise.all([
    Users.find({ User_uuid: { $ne: user.User_uuid }, Office_pc: { $ne: true } }).select('User_uuid User_name').sort({ User_name: 1 }).lean(), today({}),
  ]);
  const marks = new Map(days.map((d) => [d.Employee_uuid, d]));
  return people.filter((p) => p.User_name && !hasEnded(marks.get(p.User_uuid)))
    .map((p) => ({ uuid: p.User_uuid, name: p.User_name, started: marks.has(p.User_uuid) }));
}

/** Carries "done", or taking it back, over to the task or order itself. */
async function carryOver(user, row, now = new Date()) {
  if (row.Kind === 'task') {
    await Usertasks.updateOne({ _id: mongoId(row), Status: row.Done ? { $not: FINISHED } : 'Completed' }, { $set: { Status: row.Done ? 'Completed' : 'Pending' } });
  }
  if (row.Kind !== 'order') return;
  // Only this part is finished. The stage stays: the office decides what comes next.
  const order = await Orders.findById(mongoId(row)).select('Status').lean();
  const last = (order?.Status?.length || 0) - 1;
  if (last < 0) return;
  const at = `Status.${last}`;
  const same = { _id: order._id, Status: { $size: last + 1 }, [`${at}.Assigned`]: order.Status[last].Assigned };
  if (row.Done) await Orders.updateOne(same, { $set: { [`${at}.Done_at`]: now, [`${at}.Done_by`]: user.User_name } });
  else await Orders.updateOne({ ...same, [`${at}.Done_by`]: user.User_name }, { $unset: { [`${at}.Done_at`]: 1, [`${at}.Done_by`]: 1 } });
}

/** Saves one answer: done, pending with a reason, or given to a colleague for today. */
async function answerWork(user, { id, done, reason, to } = {}) {
  const [[day], items, reasons] = await Promise.all([today({ Employee_uuid: user.User_uuid }), dayWork(user), pendingReasons()]);
  if (!day || hasEnded(day)) throw refuse(409, day ? 'Your day has ended.' : 'Start your day first.');
  const item = items.find((w) => w.id === id);
  if (!item) throw refuse(409, 'This work is not in your list any more.', { work: items, reasons });
  const was = item.answer;
  if (was?.givenTo && was.done) throw refuse(409, `${was.givenTo} has already finished this.`, { work: items, reasons });

  const row = { Ref: item.id, Kind: item.kind, Title: item.title, Done: false, Reason: '' };
  if (to !== undefined) {
    if (item.from) throw refuse(400, `This is the work of ${item.from}. Mark it as complete or pending.`);
    const person = (await colleagues(user)).find((p) => p.uuid === to);
    if (!person) throw refuse(409, 'This person cannot take work today. Please choose another.');
    Object.assign(row, { Given_to: person.uuid, Given_name: person.name });
  } else if (done === true) row.Done = true;
  else if (done === false && reasons.includes(reason)) row.Reason = reason;
  else throw refuse(400, 'Choose complete, or pending with a reason.');

  if (row.Done || was?.done) await carryOver(user, row);
  const open = { _id: day._id, 'User.Type': { $ne: 'Out' } };
  const changed = await Attendance.updateOne({ ...open, 'Work.Ref': id }, { $set: { 'Work.$': row } });
  if (!changed.matchedCount) await Attendance.updateOne({ ...open, 'Work.Ref': { $ne: id } }, { $push: { Work: row } });
}

/** The answers to keep with the end of the day. Refuses until every item has one. */
async function checkWork(user) {
  const items = await dayWork(user);
  if (items.some((item) => !item.answer)) {
    throw refuse(409, 'Mark each task first: complete, pending, or given to someone.', { work: items, reasons: await pendingReasons() });
  }
  const [day] = await today({ Employee_uuid: user.User_uuid });
  return items.map((item) => day.Work.find((row) => row.Ref === item.id));
}

/** The people of an office PC with their open work, and how their day stands. */
async function workOfPc(pcId) {
  const pc = await Users.findById(pcId).select('Pc_users').lean();
  const people = await Users.find({ User_uuid: { $in: pc?.Pc_users || [] }, Office_pc: { $ne: true } })
    .select('User_uuid User_name Mobile_number Fixed_tasks').sort({ User_name: 1 }).lean();
  const days = await Attendance.find({ Employee_uuid: { $in: people.map((p) => p.User_uuid) }, Date: businessDayKey() }).select('Employee_uuid User').lean();
  const marks = new Map(days.map((d) => [d.Employee_uuid, d.User]));
  return Promise.all(people.map(async (person) => ({
    uuid: person.User_uuid, name: person.User_name, day: marks.get(person.User_uuid)?.at(-1)?.Type || '', work: toDo(await dayWork(person)),
  })));
}

/** Replaces the people of a PC. */
async function setPcPeople(pcUuid, userUuids) {
  const wanted = [...new Set(userUuids)];
  const known = await Users.countDocuments({ User_uuid: { $in: wanted }, Office_pc: { $ne: true } });
  if (known !== wanted.length) throw refuse(400, 'One of these users was not found. Please open the page again.');
  const pc = await Users.findOneAndUpdate({ User_uuid: pcUuid, Office_pc: true }, { $set: { Pc_users: wanted } }, { new: true }).lean();
  if (!pc) throw refuse(404, 'Office PC not found.');
  return pc;
}

/** Replaces the fixed daily tasks of a person; each must be in the list. */
async function setFixedTasks(userUuid, tasks) {
  const wanted = [...new Set(tasks)];
  const known = await ListEntry.countDocuments({ list: 'fixed-tasks', name: { $in: wanted } });
  if (known !== wanted.length) throw refuse(400, 'One of these tasks is not in the list any more. Please open the page again.');
  const user = await Users.findOneAndUpdate({ User_uuid: userUuid, Office_pc: { $ne: true } }, { $set: { Fixed_tasks: wanted } }, { new: true }).lean();
  if (!user) throw refuse(404, 'User not found.');
  return user;
}

/** The message after "Start day". */
function workMessage(user, work) {
  const name = user.User_name || 'Team';
  if (!work.length) return `Hello ${name}, you do not have any pending assigned tasks right now.`;
  const line = (w, i) => `${i + 1}. ${[w.title, w.kind === 'order' && w.detail, w.due && `Due ${new Date(w.due).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}`].filter(Boolean).join(' - ')}`;
  return `Hello ${name}, here are your pending assigned tasks:\n${work.map(line).join('\n')}`;
}

module.exports = { openWork, dayWork, toDo, colleagues, answerWork, pendingReasons, checkWork, workOfPc, setPcPeople, setFixedTasks, workMessage };
