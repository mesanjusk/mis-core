const jwt = require('jsonwebtoken');
const { accessName } = require('./listMeanings');

/** The login token of a user. `sv` lets a password or role change end it early (see requireAuth). */
const signSession = (user) => jwt.sign(
  {
    id: user._id,
    userName: user.User_name,
    userGroup: user.User_group,
    sv: Number(user.Session_version || 0),
  },
  process.env.ACCESS_TOKEN_SECRET,
  { expiresIn: process.env.JWT_EXPIRY || '30d' }
);

/** What a browser needs to be signed in as this user. */
const sessionAnswer = (user) => ({
  token: signSession(user),
  // What the group works as: the screens decide by it, whatever its name.
  userGroup: accessName(user.User_group),
  groupName: user.User_group,
  userMobile: user.Mobile_number,
  permissions: user.permissions || {},
});

const RENEW_AFTER_S = 24 * 60 * 60;

/** A fresh token when the caller's is over a day old, so daily use never runs out. */
const renewedToken = (user, issuedAt) =>
  (Date.now() / 1000 - Number(issuedAt || 0) > RENEW_AFTER_S ? { token: signSession(user) } : {});

module.exports = { signSession, sessionAnswer, renewedToken };
