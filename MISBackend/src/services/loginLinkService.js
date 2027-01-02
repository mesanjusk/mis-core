// One-time login links, made by the super admin.
// - For a person: opened once on their own phone, that browser can then mark their
//   attendance by scanning the office QR. It opens nothing else of the MIS.
// - For an office PC: opened once on that PC, that browser can then use the MIS.
//
// A link is as good as a password until it is used, so only its hash is stored,
// it works once, it expires, and only someone who may set passwords can make it.
const crypto = require('crypto');
const Users = require('../repositories/users');
const { levelOf } = require('./editApprovalService');
const { hashPassword } = require('../utils/password');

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
    { returnDocument: 'before' }
  ).select('+Login_link').lean();

  // A password or role change after the link was made cancels it too.
  if (!user || Number(user.Login_link.sv) !== Number(user.Session_version || 0)) {
    throw refuse(400, 'This link was already used or is too old. Please ask the admin for a new one.');
  }
  if (!user.Office_pc) return user;
  // One browser for each PC: the one signed in before stops working.
  return Users.findByIdAndUpdate(user._id, { $inc: { Session_version: 1 }, $set: { Office_pc_since: new Date() } }, { returnDocument: 'after' }).lean();
}

// ---------- Office PCs ----------
const listPcs = () => Users.find({ Office_pc: true }).select('User_uuid User_name User_group Office_pc_since Pc_users').sort({ _id: 1 }).lean();

/** Adds the next office PC: "PC 1", "PC 2", ... */
async function addPc(by) {
  if (await levelOf(by) !== 'super') throw refuse(403, 'Only the super admin can add an office PC.');
  const taken = new Set(await Users.distinct('User_name'));
  let n = 1;
  while (taken.has(`PC ${n}`)) n += 1;
  // A PC has no phone. Letters only, so that no message is ever sent to it.
  const noPhone = [...crypto.randomBytes(12)].map((b) => String.fromCharCode(97 + (b % 26))).join('');
  return Users.create({
    User_name: `PC ${n}`, User_group: 'Office User', Amount: 0, Office_pc: true,
    Mobile_number: `office-pc-${noPhone}`, Password: hashPassword(crypto.randomBytes(32).toString('hex')),
  });
}

/** Closes the MIS on that PC until a new link is opened there. */
async function signOutPc({ userUuid, by }) {
  if (await levelOf(by) !== 'super') throw refuse(403, 'Only the super admin can sign out an office PC.');
  const pc = await Users.findOneAndUpdate({ User_uuid: userUuid, Office_pc: true },
    { $inc: { Session_version: 1 }, $unset: { Login_link: 1, Office_pc_since: 1 } }, { returnDocument: 'after' }).lean();
  if (!pc) throw refuse(404, 'Office PC not found.');
  return pc;
}

module.exports = { makeLinks, useLink, listPcs, addPc, signOutPc };
