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
const logger = require('../utils/logger');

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

/** The answers as they are kept with the attendance. Refuses until every open item has one. */
async function checkWork(user, answers) {
  const [items, reasons] = await Promise.all([openWork(user), pendingReasons()]);
  const given = new Map((Array.isArray(answers) ? answers : []).filter(Boolean).map((a) => [a.id, a]));
  return items.map(({ id, kind, title }) => {
    const answer = given.get(id);
    const done = answer?.done === true;
    if (!done && !(answer?.done === false && reasons.includes(answer.reason))) {
      throw refuse(409, 'Mark each task as complete, or as pending with a reason, before you end the day.', { work: items, reasons });
    }
    return { Ref: id, Kind: kind, Title: title, Done: done, Reason: done ? '' : answer.reason };
  });
}

/** Carries the answers over to the tasks and orders themselves. */
async function saveWork(user, rows, now = new Date()) {
  const ids = (kind) => rows.filter((r) => r.Done && r.Kind === kind).map((r) => r.Ref.slice(kind.length + 1));
  await Usertasks.updateMany({ _id: { $in: ids('task') }, Status: { $not: FINISHED } }, { $set: { Status: 'Completed' } });
  for (const id of ids('order')) {
    // Only the person's own part is finished. The stage stays: the office decides what comes next.
    const order = await Orders.findById(id).select('Status').lean();
    const last = (order?.Status?.length || 0) - 1;
    if (last < 0 || order.Status[last].Assigned !== user.User_name) continue;
    await Orders.updateOne(
      { _id: id, Status: { $size: last + 1 }, [`Status.${last}.Assigned`]: user.User_name },
      { $set: { [`Status.${last}.Done_at`]: now, [`Status.${last}.Done_by`]: user.User_name } }
    );
  }
}

/** The people of an office PC with their open work, and how their day stands. */
async function workOfPc(pcId) {
  const pc = await Users.findById(pcId).select('Pc_users').lean();
  const people = await Users.find({ User_uuid: { $in: pc?.Pc_users || [] }, Office_pc: { $ne: true } })
    .select('User_uuid User_name Mobile_number Fixed_tasks').sort({ User_name: 1 }).lean();
  const days = await Attendance.find({ Employee_uuid: { $in: people.map((p) => p.User_uuid) }, Date: businessDayKey() }).select('Employee_uuid User').lean();
  const marks = new Map(days.map((d) => [d.Employee_uuid, d.User]));
  return Promise.all(people.map(async (person) => ({
    uuid: person.User_uuid, name: person.User_name, day: marks.get(person.User_uuid)?.at(-1)?.Type || '', work: await openWork(person),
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

const saveWorkSafely = (user, rows) => saveWork(user, rows)
  .catch((err) => logger.error({ err: err.message, user: user.User_name }, 'The day is ended, but its finished tasks were not all closed'));

module.exports = { openWork, pendingReasons, checkWork, saveWork: saveWorkSafely, workOfPc, setPcPeople, setFixedTasks, workMessage };
