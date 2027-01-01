// Attendance is marked only by scanning the QR in the office. The words that
// once marked it on WhatsApp now only tell staff so.
const User = require('../repositories/users');
const { renderTemplate } = require('./whatsappTemplateService');
const { normalizePhone } = require('../utils/phone');

const OLD_COMMANDS = new Set([
  'start', 'hi', 'lunch', 'break', 'restart', 'back', 'resume', 'end', 'done', 'close',
]);

async function findEmployeeByWhatsAppNumber(rawPhone) {
  const normalizedPhone = normalizePhone(rawPhone);
  if (!normalizedPhone) return null;
  const last10 = normalizedPhone.slice(-10);

  return User.findOne({
    $or: [
      { phone: normalizedPhone },
      { phone: `+${normalizedPhone}` },
      { phone: last10 },
      { Mobile_number: last10 },
      {
        $expr: {
          $eq: [{ $toString: '$Mobile_number' }, last10],
        },
      },
    ],
  }).lean();
}

/** Answers an old attendance word or button. Never marks anything. */
async function answerOldAttendanceCommand({ payload, sendText }) {
  const text = String(payload?.message || payload?.text || '').trim().toLowerCase();
  const isButton = String(payload?.replyId || '').startsWith('attn:');
  if (!isButton && !OLD_COMMANDS.has(text)) return { handled: false };

  // Someone who is not staff gets no answer, as before.
  if (await findEmployeeByWhatsAppNumber(payload?.from)) {
    const { body } = await renderTemplate('attendance.qr_only');
    await sendText({ to: payload.from, body });
  }
  return { handled: true, success: false, reason: 'qr_only' };
}

module.exports = { answerOldAttendanceCommand, findEmployeeByWhatsAppNumber };
