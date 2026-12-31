// One-time login links: the super admin sends each person a link, they open it
// once on their own phone, and that browser can then mark their attendance by
// scanning the office QR. It opens nothing else of the MIS.
//
// A link is as good as a password until it is used, so only its hash is stored,
// it works once, it expires, and only someone who may set passwords can make it.
const crypto = require('crypto');
const Users = require('../repositories/users');
const { levelOf } = require('./editApprovalService');

const VALID_MS = 7 * 24 * 60 * 60 * 1000;

const refuse = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const hashOf = (token) => crypto.createHash('sha256').update(token).digest('hex');

/** New links for these users. An unused older link of the same person stops working. */
async function makeLinks({ userUuids, by }) {
  if (await levelOf(by) !== 'super') throw refuse(403, 'Only the super admin can make login links.');

  const users = await Users.find({ User_uuid: { $in: userUuids } })
    .select('User_uuid User_name Mobile_number Session_version').lean();
  const expiresAt = new Date(Date.now() + VALID_MS);
  const links = users.map((user) => ({ user, token: crypto.randomBytes(32).toString('base64url') }));

  if (links.length) {
    await Users.bulkWrite(links.map(({ user, token }) => ({
      updateOne: {
        filter: { _id: user._id },
        update: { $set: { Login_link: { hash: hashOf(token), expires_at: expiresAt, sv: Number(user.Session_version || 0) } } },
      },
    })));
  }
  return links.map(({ user, token }) => ({
    userUuid: user.User_uuid, name: user.User_name, mobile: user.Mobile_number, token, expiresAt,
  }));
}

/** Uses a link up and returns its user. */
async function useLink(token) {
  // Found and removed in one step, so two phones cannot both use it.
  const user = await Users.findOneAndUpdate(
    { 'Login_link.hash': hashOf(token), 'Login_link.expires_at': { $gt: new Date() } },
    { $unset: { Login_link: 1 } },
    { new: false }
  ).select('+Login_link').lean();

  // A password or role change after the link was made cancels it too.
  if (!user || Number(user.Login_link.sv) !== Number(user.Session_version || 0)) {
    throw refuse(400, 'This link was already used or is too old. Please ask the admin for a new one.');
  }
  return user;
}

module.exports = { makeLinks, useLink };
