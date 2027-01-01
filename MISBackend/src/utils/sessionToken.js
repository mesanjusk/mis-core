const jwt = require('jsonwebtoken');
const { accessName } = require('./listMeanings');

/**
 * What a login may open; requireAuth enforces it.
 * - ATTENDANCE_ONLY: a person's phone. It may only mark its own attendance.
 * - OFFICE_PC: a browser on an office PC, signed in by that PC's link.
 * - none: an admin who signed in with a password.
 */
const ATTENDANCE_ONLY = 'attendance';
const OFFICE_PC = 'office_pc';

// An office PC has nobody to sign it in again. It stays signed in until an admin
// signs it out, which raises its Session_version.
const OFFICE_PC_EXPIRY = '1825d';

/** The login token of a user. `sv` lets a password or role change end it early (see requireAuth). */
const signSession = (user, scope) => jwt.sign(
  {
    id: user._id,
    userName: user.User_name,
    userGroup: user.User_group,
    sv: Number(user.Session_version || 0),
    ...(scope ? { scope } : {}),
  },
  process.env.ACCESS_TOKEN_SECRET,
  { expiresIn: scope === OFFICE_PC ? OFFICE_PC_EXPIRY : process.env.JWT_EXPIRY || '30d' }
);

/** What a browser needs to be signed in as this user. */
const sessionAnswer = (user, scope) => ({
  token: signSession(user, scope),
  // What the group works as: the screens decide by it, whatever its name.
  userGroup: accessName(user.User_group),
  groupName: user.User_group,
  userMobile: user.Mobile_number,
  permissions: user.permissions || {},
});

const RENEW_AFTER_S = 24 * 60 * 60;

/**
 * The token a browser keeps after scanning the QR, always for attendance only: a
 * full login is replaced at once, and one over a day old is renewed so that daily
 * use never runs out.
 */
const tokenAfterScan = (user, session) =>
  (session.scope !== ATTENDANCE_ONLY || Date.now() / 1000 - Number(session.iat || 0) > RENEW_AFTER_S
    ? { token: signSession(user, ATTENDANCE_ONLY) } : {});

module.exports = { ATTENDANCE_ONLY, OFFICE_PC, signSession, sessionAnswer, tokenAfterScan };
