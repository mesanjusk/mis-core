const express = require("express");
const router = express.Router();
const Attendance = require("../repositories/attendance");
const User = require("../repositories/users");
const dayWork = require('../services/dayWorkService');
const { formatIST } = require("../utils/dateTime");
const { sendWhatsAppText } = require('../services/unifiedWhatsAppService');
const normalizeWhatsAppNumber = require("../utils/normalizeNumber");
const logger = require('../utils/logger');
const { requireAuth } = require('../middleware/auth');
const { requireAdminOrOwner } = require('../middleware/authorize');
const diaryPhotos = require('../middleware/diaryPhotos');
const { readDay, saveDay } = require('../services/diaryDayService');
const { officeToday } = require('../services/diaryRows');
const attendanceQr = require('../services/attendanceQrService');
const { OFFICE_PC, tokenAfterScan } = require('../utils/sessionToken');
// Pino expects structured fields before the message. Passing err.message as
// an extra positional argument hid the provider's actual failure reason in
// production, even though an attendance message could later succeed.
const logAttendanceWhatsAppFailure = (error) => {
  const reason = String(error?.message || 'Unknown WhatsApp send failure')
    .slice(0, 350)
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\b\d{10,15}\b/g, '[phone]')
    .replace(/[A-Za-z0-9_-]{40,}/g, '[redacted]');
  logger.error({
    errorType: String(error?.name || 'Error'),
    code: String(error?.code || '').slice(0, 64),
    statusCode: Number(error?.statusCode || error?.response?.status || 0) || null,
    reason,
  }, 'Failed to send pending task WhatsApp after attendance');
};

/** After "In": the person's pending work, also sent to them on WhatsApp. */
const afterMark = async (user, type) => {
  if (type !== 'In') return;
  if (user?.Mobile_number) {
    try {
      await sendWhatsAppText({
        to: normalizeWhatsAppNumber(user.Mobile_number),
        body: dayWork.workMessage(user, dayWork.toDo(await dayWork.dayWork(user))),
        source: 'ATTENDANCE',
        activity: 'ATTENDANCE',
        contactName: user.User_name || '',
      });
    } catch (err) {
      logAttendanceWhatsAppFailure(err);
    }
  }
};

// Attendance is marked only by scanning the QR in the office (/qr/mark).
router.use(requireAuth);

// ---------- The QR printed in the office ----------
const qrFailed = (res, error) => {
  const { status, message, work, reasons } = error;
  if (status) return res.status(status).json({ success: false, message, ...(work ? { work, reasons } : {}) });
  logger.error({ err: error.message }, 'QR attendance failed');
  return res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
};

router.get('/qr/code', requireAdminOrOwner, async (_req, res) => {
  try {
    res.json({ success: true, code: await attendanceQr.readCode() });
  } catch (error) { qrFailed(res, error); }
});

router.post('/qr/code', requireAdminOrOwner, async (_req, res) => {
  try {
    res.json({ success: true, code: await attendanceQr.newCode() });
  } catch (error) { qrFailed(res, error); }
});

// These act only for the signed-in person; no name is taken from the request.
router.use(['/qr/today', '/qr/mark', '/qr/work', '/qr/daybook'], (req, res, next) => (req.user.scope === OFFICE_PC
  ? res.status(403).json({ success: false, message: 'This is an office PC. Scan the QR with your own phone.' }) : next()));
// The person's work, from the start of the day until its end.
const workNow = async (user, { marks, next }) => {
  if (!marks.length || !next.length) return {};
  const [work, reasons, people] = await Promise.all([dayWork.dayWork(user), dayWork.pendingReasons(), dayWork.colleagues(user)]);
  return { work, reasons, people };
};

router.post('/qr/today', async (req, res) => {
  try {
    const user = await User.findById(req.user.id).lean();
    const result = await attendanceQr.today({ code: req.body?.code, employeeUuid: user.User_uuid });
    res.json({ success: true, name: user.User_name, ...result, ...await workNow(user, result), ...tokenAfterScan(user, req.user) });
  } catch (error) { qrFailed(res, error); }
});

router.post('/qr/mark', async (req, res) => {
  try {
    const user = await User.findById(req.user.id).lean();
    const { code, type } = req.body || {};
    const result = await attendanceQr.mark({
      code, type, employeeUuid: user.User_uuid, checkWork: () => dayWork.checkWork(user),
    });
    // The mark is saved by now: failing to read the work must not say otherwise.
    const work = await workNow(user, result).catch(() => ({}));
    res.json({ success: true, name: user.User_name, ...result, ...work, ...tokenAfterScan(user, req.user) });
    // The mark is saved and answered; the WhatsApp message must not hold up the phone.
    afterMark(user, type).catch(logAttendanceWhatsAppFailure);
  } catch (error) { qrFailed(res, error); }
});

// One task of the day: done, pending with a reason, or given to a colleague for today.
router.post('/qr/work', async (req, res) => {
  try {
    const user = await User.findById(req.user.id).lean();
    const { code, ...answer } = req.body || {};
    await attendanceQr.checkCode(code);
    await dayWork.answerWork(user, answer);
    const result = await attendanceQr.today({ code, employeeUuid: user.User_uuid });
    res.json({ success: true, name: user.User_name, ...result, ...await workNow(user, result), ...tokenAfterScan(user, req.user) });
  } catch (error) { qrFailed(res, error); }
});

// The Day Book task: the page is photographed on the phone and read here. Nothing is
// saved until the person has checked the entries.
const onePhoto = (req, res, next) => diaryPhotos.single('file')(req, res, (err) => (err
  ? res.status(400).json({ success: false, message: 'This photo cannot be used. Please take it again.' }) : next()));

router.post('/qr/daybook/read', onePhoto, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).lean();
    await attendanceQr.checkCode(req.body?.code);
    await dayWork.checkPhotoTask(user, req.body?.id);
    if (!req.file) return res.status(400).json({ success: false, message: 'Take the photo of the page first.' });
    return res.json({ success: true, result: await readDay([req.file]) });
  } catch (error) {
    if (error.status) return qrFailed(res, error);
    logger.error({ err: error.message }, 'Day Book photo could not be read');
    return res.status(502).json({ success: false, message: 'The photo could not be read just now. Please try again, or mark the task as pending.' });
  }
});

// A phone adds to the day and never replaces it. Older days are for the office.
const PHOTO_DAYS = 7;
router.post('/qr/daybook/save', async (req, res) => {
  try {
    const user = await User.findById(req.user.id).lean();
    const { code, id, date, opening_balance, closing_balance, rows } = req.body || {};
    await attendanceQr.checkCode(code);
    await dayWork.checkPhotoTask(user, id);
    const age = (new Date(officeToday()) - new Date(`${date}T00:00:00.000Z`)) / 86_400_000;
    if (age > PHOTO_DAYS) return res.status(400).json({ success: false, message: `This page is older than ${PHOTO_DAYS} days. Check the date, or ask the office to enter it.` });
    const { message } = await saveDay({ page: { date, opening_balance, closing_balance, rows: Array.isArray(rows) ? rows : [] }, uploadedBy: user.User_name, choice: 'add' });
    await dayWork.answerWork(user, { id, done: true }, { photoSaved: true });
    const result = await attendanceQr.today({ code, employeeUuid: user.User_uuid });
    return res.json({ success: true, message, name: user.User_name, ...result, ...await workNow(user, result), ...tokenAfterScan(user, req.user) });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ success: false, message: 'Someone else saved this day just now. Please save again.' });
    return qrFailed(res, error);
  }
});

// The work of the people who sit at this office PC.
router.get('/pc-work', async (req, res) => {
  try {
    res.json({ success: true, result: req.user.scope === OFFICE_PC ? await dayWork.workOfPc(req.user.id) : [] });
  } catch (error) { qrFailed(res, error); }
});

router.get("/GetAttendanceList", requireAdminOrOwner, async (req, res) => {
  try {
    const filter = {};
    if (req.query.from || req.query.to) {
      filter.Date = {};
      if (req.query.from) filter.Date.$gte = new Date(req.query.from);
      if (req.query.to) filter.Date.$lte = new Date(req.query.to);
    }

    // No implicit rolling cutoff here. The Attendance dashboard owns its
    // selected date/range and must be able to browse every stored record
    // (including older months such as April). Callers that want a bounded
    // response can still pass ?from= and/or ?to= explicitly.
    const data = await Attendance.find(filter).sort({ Date: -1 });
    const result = data.map((record) => {
      const recordObj = record.toObject ? record.toObject() : record;
      return {
        ...recordObj,
        User: Array.isArray(recordObj.User)
          ? recordObj.User.map((entry) => ({
              ...entry,
              ist: formatIST(entry?.CreatedAt),
            }))
          : [],
        createdAtIST: formatIST(recordObj.createdAt),
        updatedAtIST: formatIST(recordObj.updatedAt),
      };
    });

    // Empty attendance is a valid report result, not a missing resource.
    res.json({ success: true, result });
  } catch (err) {
    logger.error("Error fetching attendance:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
