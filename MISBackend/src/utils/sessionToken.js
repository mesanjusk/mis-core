const jwt = require('jsonwebtoken');
const { accessName } = require('./listMeanings');

/**
 * The scope of a login made by a one-time link or from the scanned QR: it may
 * only mark its own attendance (requireAuth enforces it). A password login on
 * the normal login page has no scope.
 */
const ATTENDANCE_ONLY = 'attendance';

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
  { expiresIn: process.env.JWT_EXPIRY || '30d' }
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

/** A fresh token when the caller's is over a day old, so daily use never runs out. It may do no more than the old one. */
const renewedToken = (user, session) =>
  (Date.now() / 1000 - Number(session.iat || 0) > RENEW_AFTER_S ? { token: signSession(user, session.scope) } : {});

module.exports = { ATTENDANCE_ONLY, signSession, sessionAnswer, renewedToken };
