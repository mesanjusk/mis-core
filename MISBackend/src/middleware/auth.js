const jwt = require('jsonwebtoken');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');
const Users = require('../repositories/users');
const { ensureFresh } = require('../utils/listMeanings');
const { ATTENDANCE_ONLY, OFFICE_PC } = require('../utils/sessionToken');
const { tierFor } = require('../utils/roleHierarchy');

// All that a login for attendance only may do.
const ATTENDANCE_PATHS = ['/api/attendance/qr/today', '/api/attendance/qr/mark', '/api/attendance/qr/work', '/api/attendance/qr/daybook/read', '/api/attendance/qr/daybook/save'];

/** The bare JWT from an `Authorization: Bearer <token>` header. */
const token = (authHeader) => authHeader.split(' ')[1];
const invalidSession = (message) => {
  const error = new AppError(message, 401);
  error.code = 'AUTH_SESSION_INVALID';
  return error;
};

/**
 * Verify the token's signature and return its payload, or throw an AppError.
 */
const decodeToken = (token, path) => {
  try {
    return jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      logger.info({ path }, 'Expired token presented');
      throw invalidSession('Token expired. Please log in again.');
    }
    logger.warn({ err: error.message, path }, 'Invalid token');
    throw invalidSession('Invalid or expired token');
  }
};

/**
 * Check the token against the account it names, and return the session it
 * represents.
 *
 * A valid signature only proves the token was issued; it says nothing about
 * whether the account still exists, still holds the role written into it, or
 * has since been revoked. Tokens can be long-lived, so trusting the payload
 * alone would keep deleted and demoted users working until expiry — and a token
 * naming a user who no longer exists passed the permission guard entirely,
 * because a missing row read as an empty, permissive permissions object.
 *
 * The permissions sub-document is cached on the request so a later
 * requirePermission check reuses this read rather than issuing its own.
 *
 * @throws {AppError} 401 when the session is no longer valid, 403 when it is for
 *   attendance only and asks for anything else (a socket has no request: refused)
 */
const resolveSession = async (payload, req) => {
  const id = payload.id || payload._id || payload.userId;
  if (!id) throw invalidSession('Invalid token payload');

  const forAttendance = req?.method === 'POST' && ATTENDANCE_PATHS.includes(String(req.originalUrl).split('?')[0]);
  // Any scope this server does not know is refused everywhere.
  if (payload.scope && payload.scope !== OFFICE_PC && !(payload.scope === ATTENDANCE_ONLY && forAttendance)) {
    throw new AppError('This login is only for attendance. The MIS opens only on the office PCs.', 403);
  }

  await ensureFresh();
  const user = await Users.findById(id)
    .select('User_name User_group permissions Session_version Office_pc')
    .lean();

  if (!user) {
    logger.warn({ id, path: req?.originalUrl }, 'Token presented for a user that no longer exists');
    throw invalidSession('Session is no longer valid. Please log in again.');
  }

  const tokenVersion  = Number(payload.sv || 0);
  const storedVersion = Number(user.Session_version || 0);
  if (tokenVersion !== storedVersion) {
    logger.info({ id, path: req?.originalUrl }, 'Token presented after session revocation');
    throw invalidSession('Session has expired. Please log in again.');
  }

  // The MIS opens for admins and on the office PCs, for nobody else. A staff login
  // from before this rule may still mark attendance, and becomes attendance-only then.
  const mayOpenMis = payload.scope === OFFICE_PC ? user.Office_pc : tierFor(user.User_group) >= 4;
  if (!forAttendance && !mayOpenMis) {
    throw invalidSession('The MIS opens only on the office PCs.');
  }

  if (req) req._permissions = user.permissions || {};

  return {
    ...payload,
    id: String(user._id),
    userName: user.User_name,
    // The CURRENT role, not the one written into the token — a demotion has to
    // take effect without waiting for the token to expire.
    userGroup: user.User_group,
  };
};

/**
 * requireAuth — validates the Bearer JWT and the session behind it.
 * Sets req.user = { id, userName, userGroup, ...payload }
 */
const requireAuth = async (req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(invalidSession('Authorization token is required'));
  }

  try {
    const payload = decodeToken(token(authHeader), req.originalUrl);
    req.user = await resolveSession(payload, req);
    return next();
  } catch (error) {
    return next(error instanceof AppError ? error : invalidSession('Invalid or expired token'));
  }
};

/**
 * optionalAuth — attaches user if token present, does not block if absent.
 * Useful for endpoints that behave differently for authenticated users.
 */
const optionalAuth = async (req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next();
  }

  try {
    const payload = jwt.verify(token(authHeader), process.env.ACCESS_TOKEN_SECRET);
    // Same session check as requireAuth: a revoked or deleted account must not
    // arrive as an identified caller just because the route tolerates none.
    req.user = await resolveSession(payload, req);
  } catch {
    // Silently unidentified in optional mode — an invalid, expired or revoked
    // token leaves req.user unset rather than failing the request.
    delete req.user;
  }
  return next();
};

/**
 * requireInternalKey — validates X-Internal-Key header.
 * Use for cron-job / server-to-server endpoints (scheduler, reminders).
 */
const requireInternalKey = (req, _res, next) => {
  const key = req.headers['x-internal-key'] || req.query?.internalKey;
  const expected = process.env.INTERNAL_API_KEY;

  if (!expected) {
    logger.warn({ path: req.originalUrl }, 'INTERNAL_API_KEY not set — blocking request');
    return next(new AppError('Internal API not configured', 503));
  }

  if (!key || key !== expected) {
    return next(new AppError('Invalid or missing internal API key', 401));
  }

  return next();
};

module.exports = {
  decodeToken,
  resolveSession,
  requireAuth,
  optionalAuth,
  requireInternalKey,
};
