const express = require("express");
const router = express.Router();
const Attendance = require("../repositories/attendance");
const User = require("../repositories/users");
const Usertasks = require("../repositories/usertask");
const { getPendingOrdersForUser } = require("../services/orderTaskService");
const { formatIST } = require("../utils/dateTime");
const { sendWhatsAppText } = require('../services/unifiedWhatsAppService');
const normalizeWhatsAppNumber = require("../utils/normalizeNumber");
const logger = require('../utils/logger');
const { requireAuth } = require('../middleware/auth');
const { requireAdminOrOwner } = require('../middleware/authorize');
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

const toLower = (value = "") => String(value || "").trim().toLowerCase();

const normalizeTaskStatus = (task) =>
  toLower(task?.TaskStatus || task?.Status || task?.status || task?.Task_Status || "pending");

const isPendingUsertask = (task) => !["completed", "done"].includes(normalizeTaskStatus(task));

const matchUsertaskToUser = (task, user) => {
  const taskUser = String(task?.User || task?.AssignedTo || task?.Assigned || "").trim();
  const userName = String(user?.User_name || "").trim();
  const mobile = String(user?.Mobile_number || "").replace(/\D/g, "");

  if (!taskUser) return false;
  if (taskUser === userName) return true;
  if (taskUser.replace(/\D/g, "") && taskUser.replace(/\D/g, "") === mobile) return true;
  return false;
};

const buildCombinedAssignments = async (user) => {
  const orderSnapshot = await getPendingOrdersForUser(user.User_name).catch(() => ({ orders: [] }));
  const orderAssignments = Array.isArray(orderSnapshot?.orders) ? orderSnapshot.orders : [];

  const mobileDigits = String(user?.Mobile_number || '').replace(/\D/g, '');
  const userFilter = mobileDigits
    ? { $or: [{ User: user.User_name }, { User: mobileDigits }] }
    : { User: user.User_name };
  const allUsertasks = await Usertasks.find({
    ...userFilter,
    Status: { $nin: ['Completed', 'Done', 'completed', 'done'] },
  }).lean();
  const usertaskAssignments = allUsertasks.filter((task) => matchUsertaskToUser(task, user));

  return {
    orders: orderAssignments,
    usertasks: usertaskAssignments,
    combined: [
      ...orderAssignments.map((item) => ({
        id: String(item?._id || item?.Order_uuid || item?.Order_Number || ""),
        source: "order",
        title: `Order #${item?.Order_Number || "-"}`,
        taskName: item?.latestStatusTask?.Task || item?.stage || "Design",
        dueDate: item?.dueDate || null,
        raw: item,
      })),
      ...usertaskAssignments.map((item) => ({
        id: String(item?._id || item?.Usertask_uuid || item?.Usertask_Number || ""),
        source: "usertask",
        title: item?.Usertask_name || "Task",
        taskName: item?.Usertask_name || "Task",
        dueDate: item?.Deadline || null,
        raw: item,
      })),
    ],
  };
};

const buildPendingTaskMessage = ({ user, assignments }) => {
  const orderLines = (assignments?.orders || []).map((item, index) => {
    return `${index + 1}. Order #${item?.Order_Number || "-"} - ${item?.latestStatusTask?.Task || item?.stage || "Design"}`;
  });

  const offset = orderLines.length;
  const usertaskLines = (assignments?.usertasks || []).map((item, index) => {
    const deadline = item?.Deadline ? ` | Deadline: ${new Date(item.Deadline).toLocaleDateString("en-IN")}` : "";
    return `${offset + index + 1}. ${item?.Usertask_name || "Task"}${deadline}`;
  });

  const allLines = [...orderLines, ...usertaskLines];

  if (!allLines.length) {
    return `Hello ${user?.User_name || "Team"}, you do not have any pending assigned tasks right now.`;
  }

  return `Hello ${user?.User_name || "Team"}, here are your pending assigned tasks:\n${allLines.join("\n")}`;
};

/** After "In": the person's pending work, also sent to them on WhatsApp. */
const afterMark = async (user, type) => {
  if (type !== 'In') return;
  const assignments = await buildCombinedAssignments(user);
  if (user?.Mobile_number) {
    try {
      await sendWhatsAppText({
        to: normalizeWhatsAppNumber(user.Mobile_number),
        body: buildPendingTaskMessage({ user, assignments }),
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
  if (error.status) return res.status(error.status).json({ success: false, message: error.message });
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

// Both act only for the signed-in person; no name is taken from the request.
router.use(['/qr/today', '/qr/mark'], (req, res, next) => (req.user.scope === OFFICE_PC
  ? res.status(403).json({ success: false, message: 'This is an office PC. Scan the QR with your own phone.' }) : next()));
router.post('/qr/today', async (req, res) => {
  try {
    const user = await User.findById(req.user.id).lean();
    const result = await attendanceQr.today({ code: req.body?.code, employeeUuid: user.User_uuid });
    res.json({ success: true, name: user.User_name, ...result, ...tokenAfterScan(user, req.user) });
  } catch (error) { qrFailed(res, error); }
});

router.post('/qr/mark', async (req, res) => {
  try {
    const user = await User.findById(req.user.id).lean();
    const { code, type } = req.body || {};
    const result = await attendanceQr.mark({ code, type, employeeUuid: user.User_uuid });
    res.json({ success: true, name: user.User_name, ...result, ...tokenAfterScan(user, req.user) });
    // The mark is saved and answered; the WhatsApp message must not hold up the phone.
    afterMark(user, type).catch(logAttendanceWhatsAppFailure);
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
