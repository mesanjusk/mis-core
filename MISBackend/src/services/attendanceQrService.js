// Attendance by scanning the one QR printed in the office.
//
// The QR opens the MIS with a secret code. The code only proves the QR was
// seen: who is marking comes from the login, and the time from this server.
const crypto = require('crypto');
const Attendance = require('../repositories/attendance');
const { AppSetting } = require('../repositories/appSetting');
const {
  markAttendance, getDateOnly, getCurrentAttendanceType, isTransitionAllowed, TRANSITION_MAP,
} = require('./attendanceService');
const { BUSINESS_TIMEZONE } = require('../utils/businessDay');

const SETTING = 'attendance_qr';

const refuse = (status, message) => Object.assign(new Error(message), { status });

const readCode = async () => String((await AppSetting.getSetting(SETTING, null))?.code || '');

/** Makes a new code. Any QR printed before stops working. */
async function newCode() {
  const code = crypto.randomBytes(16).toString('hex');
  await AppSetting.upsertSetting({
    key: SETTING, value: { code }, description: 'Code inside the attendance QR printed in the office',
  });
  return code;
}

async function checkCode(code) {
  const saved = await readCode();
  if (!saved || typeof code !== 'string' || code !== saved) {
    throw refuse(400, 'This QR is not valid any more. Please scan the QR in the office again, or ask the admin.');
  }
}

const todayOf = (employeeUuid, now) => Attendance.findOne({ Employee_uuid: employeeUuid, Date: getDateOnly(now) });

const allowed = (attendance, type) =>
  isTransitionAllowed({
    hasAttendance: Boolean(attendance),
    currentType: getCurrentAttendanceType(attendance),
    attendanceType: type,
  }) && !(attendance?.User || []).some((entry) => entry.Type === type);

/** Today's marks, and what may be marked next. */
const view = (attendance) => ({
  marks: (attendance?.User || []).map(({ Type, Time }) => ({ Type, Time })),
  next: Object.keys(TRANSITION_MAP).filter((type) => allowed(attendance, type)),
});

async function today({ code, employeeUuid, now = new Date() }) {
  await checkCode(code);
  return view(await todayOf(employeeUuid, now));
}

// 24-hour, as the dashboard saves it: the reports read this text.
const timeText = (now) => now.toLocaleTimeString('en-GB', { timeZone: BUSINESS_TIMEZONE, hourCycle: 'h23' });

/** `checkWork` gives the answered tasks to keep with the end of the day, or refuses. */
async function mark({ code, employeeUuid, type, checkWork, now = new Date() }) {
  await checkCode(code);
  const attendance = await todayOf(employeeUuid, now);
  if (typeof type !== 'string' || !allowed(attendance, type)) {
    throw refuse(409, 'This is already marked, or cannot be marked right now.');
  }

  const time = timeText(now);
  if (!attendance) {
    const { attendance: made, created } = await markAttendance({
      employeeUuid, type, status: 'Present', time, source: 'qr', createdAt: now,
    }).catch((error) => {
      if (error?.code === 11000) return { created: false };
      throw error;
    });
    if (!created) throw refuse(409, 'Your attendance was just marked. Please scan again to see it.');
    return view(made);
  }

  const work = type === 'Out' && checkWork ? await checkWork() : undefined;

  // One update with its own check, so a double tap cannot save the mark twice.
  const saved = await Attendance.findOneAndUpdate(
    { _id: attendance._id, 'User.Type': { $ne: type }, User: { $size: attendance.User.length } },
    {
      $push: { User: { Type: type, Time: time, SourceCommand: 'qr', CreatedAt: now } },
      ...(type === 'Out' ? { $set: { Status: 'Completed', ...(work ? { Work: work } : {}) } } : {}),
    },
    { new: true }
  );
  if (!saved) throw refuse(409, 'Your attendance was just marked. Please scan again to see it.');
  return { ...view(saved), ...(work ? { answered: work } : {}) };
}

module.exports = { readCode, newCode, today, mark };
