// Only admins edit, and an admin's edit waits for the super admin.
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server");
const mongoose = require("mongoose");
process.env.ACCESS_TOKEN_SECRET = "test-secret";
const Users = require("../../src/repositories/users");
const Items = require("../../src/repositories/items");
const Orders = require("../../src/repositories/order");
const ChangeRequest = require("../../src/repositories/changeRequest");
const { AppSetting } = require("../../src/repositories/appSetting");

let mongo, server, base, boss, admin, staff, item;
jest.setTimeout(60000);

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const app = express();
  app.use(express.json());
  app.use("/api", require("../../src/middleware/editApproval"));
  app.use("/api/approvals", require("../../src/routes/Approvals"));
  app.use("/api/items", require("../../src/routes/Items"));
  app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ success: false, message: err.message }));
  await new Promise((done) => { server = app.listen(0, done); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
afterAll(async () => { await new Promise((done) => { server.close(done); server.closeAllConnections?.(); }); await mongoose.disconnect(); await mongo.stop(); });

const person = async (name, group, n) => {
  const user = await Users.create({ User_name: name, User_group: group, Password: "x", Office_pc: true, Amount: 0, Mobile_number: `90000000${n}` });
  return { id: String(user._id), token: jwt.sign({ id: String(user._id), scope: "office_pc" }, process.env.ACCESS_TOKEN_SECRET) };
};
const call = async (who, method, path, body) => {
  const res = await fetch(base + path, { method, headers: { authorization: `Bearer ${who.token}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, ...await res.json() };
};
beforeEach(async () => {
  await Promise.all([Users, Items, Orders, ChangeRequest, AppSetting].map((M) => M.deleteMany({})));
  [boss, admin, staff] = [await person("Boss", "Admin User", 11), await person("Asha", "Admin User", 12), await person("Ravi", "Office User", 13)];
  item = await Items.create({ Item_uuid: "i1", Item_name: "Flex", Item_group: "Print" });
});
const rename = (who, name = "Flex Banner") => call(who, "PUT", `/items/update/${item._id}`, { Item_name: name });
const nameNow = async () => (await Items.findById(item._id).lean()).Item_name;

test("until a super admin is chosen admins edit at once, staff never", async () => {
  expect(await rename(staff)).toMatchObject({ status: 403, message: expect.stringContaining("Only an admin") });
  expect((await rename(admin)).status).toBe(200);
  expect(await nameNow()).toBe("Flex Banner");
});

test("an admin's edit waits, is applied once when approved, and only the super admin decides", async () => {
  const set = await call(boss, "POST", "/approvals/settings", { superAdmins: [boss.id] });
  expect(set.settings).toMatchObject({ level: "super", chosen: true });
  expect(await rename(admin)).toMatchObject({ status: 202, success: false, pendingApproval: true });
  expect(await nameNow()).toBe("Flex");
  const [waiting] = (await call(boss, "GET", "/approvals")).result;
  expect(waiting).toMatchObject({ what: "Item", name: "Flex", askedBy: "Asha", changes: [{ field: "Item name", from: "Flex", to: "Flex Banner" }] });
  expect(waiting.body).toBeUndefined();
  expect((await call(admin, "POST", `/approvals/${waiting._id}/approve`)).status).toBe(403);
  expect((await call(admin, "POST", "/approvals/settings", { superAdmins: [admin.id] })).status).toBe(403);
  expect((await call(staff, "GET", "/approvals")).status).toBe(403);
  // Also in test mode, which stops changes sent to other servers.
  const removeGuard = require("../../src/utils/testMode").installOutboundGuard();
  await expect(fetch("https://example.com", { method: "POST" })).rejects.toThrow("Test mode");
  const both = await Promise.all([1, 2].map(() => call(boss, "POST", `/approvals/${waiting._id}/approve`)));
  removeGuard();
  expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await nameNow()).toBe("Flex Banner");
  expect((await call(boss, "GET", "/approvals?status=done")).result[0]).toMatchObject({ status: "approved", decidedBy: "Boss" });
});

test("reject leaves it as it was; the super admin edits at once; the rule can be switched off", async () => {
  await call(boss, "POST", "/approvals/settings", { superAdmins: [boss.id] });
  await rename(admin);
  const [waiting] = (await call(boss, "GET", "/approvals")).result;
  expect((await call(boss, "POST", `/approvals/${waiting._id}/reject`, { note: "No" })).status).toBe(200);
  expect((await call(boss, "POST", `/approvals/${waiting._id}/approve`)).status).toBe(409);
  expect(await nameNow()).toBe("Flex");
  expect((await rename(boss, "Star")).status).toBe(200);
  await call(boss, "POST", "/approvals/settings", { on: false });
  expect((await rename(staff, "Vinyl")).status).toBe(200);
});

test("what counts as an edit", async () => {
  const { ruleFor, checkEdit } = require("../../src/services/editApprovalService");
  for (const [m, p] of [["PATCH", "/orders/1/stage"], ["PATCH", "/orders/1/assign"], ["PATCH", "/orders/jobs/j1"], ["PUT", "/orders/updateStatus/1"], ["PATCH", "/paymentfollowup/1/status"], ["PUT", "/usertasks/update/1"]]) expect(ruleFor(m, p)).toBeNull();
  for (const [m, p] of [["PUT", "/orders/UPDATEORDER/1/"], ["DELETE", "/transaction/1"], ["PATCH", "/orders/jobs/j1/cost"], ["PUT", "/rate-cards/wedding-cards/A/12"]]) expect(ruleFor(m, p)).toBeTruthy();
  const order = await Orders.create({ Order_uuid: "o1", Order_Number: 5, Customer_uuid: "c", Items: [] });
  const bill = () => checkEdit({ method: "PUT", path: `/orders/updateDelivery/${order._id}`, url: "x", body: {}, user: { id: staff.id, userGroup: "Office User" } });
  expect(await bill()).toBeNull();
  await Orders.updateOne({ _id: order._id }, { $set: { invoiceTxnUuid: "t" } });
  expect(await bill()).toMatchObject({ status: 403 });
});

test("a password never waits in the list", async () => {
  await call(boss, "POST", "/approvals/settings", { superAdmins: [boss.id] });
  expect(await call(admin, "PUT", `/users/updateUser/${staff.id}`, { Password: "secret" })).toMatchObject({ status: 403 });
  expect(await ChangeRequest.countDocuments()).toBe(0);
});

test("the super admin reads the names of the people given a fixed task", async () => {
  const task = await require("../../src/repositories/listEntry").create({ list: "fixed-tasks", name: "Clean" });
  const ravi = await Users.findOneAndUpdate({ User_name: "Ravi" }, { Fixed_tasks: ["Clean"] });
  const asha = await Users.findOne({ User_name: "Asha" });
  await call(boss, "POST", "/approvals/settings", { superAdmins: [boss.id] });
  expect((await call(admin, "PUT", `/masters/fixed-tasks/${task._id}`, { people: [ravi.User_uuid, asha.User_uuid] })).status).toBe(202);
  expect((await call(boss, "GET", "/approvals")).result[0].changes).toEqual([expect.objectContaining({ field: "Who is responsible", from: "Ravi", to: "Asha, Ravi" })]);
});
