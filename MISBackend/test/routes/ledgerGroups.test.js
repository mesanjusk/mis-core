// The ledger group API: who may do what, what it answers, and that nothing about
// the company or the classification is taken from the browser.
require("../helpers/mongoSetup");
process.env.ACCESS_TOKEN_SECRET = "test-secret-not-a-real-key";
const express = require("express");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const Users = require("../../src/repositories/users");
const ChangeRequest = require("../../src/repositories/changeRequest");
const LedgerGroup = require("../../src/repositories/ledgerGroup");
const { AppSetting } = require("../../src/repositories/appSetting");
const { prepareLedgerGroups } = require("../../src/services/ledgerGroupSeedService");
const { systemGroupId } = require("../../src/services/ledgerGroupHierarchy");
const { errorHandler } = require("../../src/middleware/errorHandler");
const meanings = require("../../src/utils/listMeanings");

const app = express();
app.use(express.json());
app.use("/api", require("../../src/middleware/editApproval"));
app.use("/api/ledger-groups", require("../../src/routes/LedgerGroups"));
app.use("/api/accounts", require("../../src/routes/Accounts"));
app.use(errorHandler);

let n = 0;
async function signIn(User_group, permissions) {
  n += 1;
  const user = await Users.create({ User_name: `U${n}`, User_group, Password: "x", Office_pc: true, Amount: 0, Mobile_number: `90000000${n}`, ...(permissions ? { permissions } : {}) });
  const token = jwt.sign({ id: String(user._id), sv: 0, scope: "office_pc" }, process.env.ACCESS_TOKEN_SECRET);
  const call = (method) => (url, body) => request(app)[method](`/api/ledger-groups${url}`).set("Authorization", `Bearer ${token}`).send(body);
  return { user, token, get: call("get"), post: call("post"), put: call("put"), patch: call("patch"), delete: call("delete") };
}
const approvalsOff = () => AppSetting.upsertSetting({ key: "edit_approval", value: { on: false, superAdmins: [] } });

beforeEach(async () => { meanings.reset(); await prepareLedgerGroups(); });

test("an admin can do everything, with the agreed answers", async () => {
  const boss = await signIn("Admin User");
  const debtors = await systemGroupId("2060");
  const made = await boss.post("", { group_name: "Local Schools", parent_group_id: debtors, alias: "Edu" });
  expect(made.status).toBe(201);
  const { id } = made.body.result;
  expect(made.body.result).toMatchObject({ group_code: "2060-01", parent_group_id: debtors, created_by: boss.user.User_name });

  const tree = (await boss.get("/tree")).body.result;
  expect(tree).toHaveLength(15);
  const assets = tree.find((g) => g.group_code === "2000");
  expect(assets).toMatchObject({ group_name: "Current Assets", account_nature: "ASSET", normal_balance: "DEBIT", is_primary: true, is_system_defined: true });
  expect(assets.children[0]).toMatchObject({ group_code: "2010", parent_group_id: assets.id, is_primary: false, children: [] });
  expect(assets.children.at(-1).children[0].id).toBe(id);

  const list = await boss.get("?search=edu&origin=custom&is_active=true&limit=5");
  expect(list.body).toMatchObject({ success: true, result: [{ id }], pagination: { total: 1, page: 1, limit: 5, pages: 1 } });
  expect((await boss.get("/dropdown?under=2060")).body.result.map((g) => g.path)).toEqual(["Current Assets > Sundry Debtors", "Current Assets > Sundry Debtors > Local Schools"]);
  expect((await boss.get(`/${id}/ancestors`)).body.result.map((g) => g.group_code)).toEqual(["2000", "2060"]);
  expect((await boss.get(`/${assets.id}/children`)).body.result).toHaveLength(6);
  expect((await boss.get(`/${assets.id}/descendants`)).body.result).toHaveLength(7);
  expect((await boss.put(`/${id}`, { group_name: "Schools" })).body.result.group_name).toBe("Schools");
  expect((await boss.patch(`/${id}/status`, { is_active: false })).body.result.is_active).toBe(false);
  expect((await boss.delete(`/${id}`)).body).toEqual({ success: true, result: { id, group_name: "Schools" } });
  expect((await boss.get(`/${id}`)).status).toBe(404);
  expect((await boss.delete(`/${debtors}`)).status).toBe(409);
  expect((await boss.post("/extended-template")).body.result.created).toHaveLength(25);
  expect((await boss.post("/initialize")).body.result.created).toEqual([]);
  expect((await boss.get("/ledger-mapping")).body.result.summary).toEqual({ mapped: 0, ambiguous: 0, conflict: 0, unmapped: 0 });
});

test("company, system flag and classification are not taken from the request", async () => {
  const boss = await signIn("Admin User");
  const parent_group_id = await systemGroupId("2060");
  for (const extra of [{ company_id: "x" }, { is_system_defined: true }, { normal_balance: "CREDIT" }, { parent_group_id: { $ne: null } }, { group_name: "" }, { group_code: "a b" }]) {
    expect((await boss.post("", { group_name: "Test", parent_group_id, ...extra })).status).toBe(400);
  }
  expect((await boss.get("?sort_by=company_uuid")).status).toBe(400);
  expect((await boss.get("?company_id=other")).body.pagination.total).toBe(28);
  expect(await LedgerGroup.countDocuments()).toBe(28);
});

test("each right is checked by itself; changing has to be granted", async () => {
  await approvalsOff();
  const parent_group_id = await systemGroupId("14000");
  const boss = await signIn("Admin User");
  const { id } = (await boss.post("", { group_name: "Tea", parent_group_id })).body.result;
  const tries = {
    canCreateLedgerGroups: (u) => u.post("", { group_name: "New One", parent_group_id }),
    canEditLedgerGroups: (u) => u.put(`/${id}`, { alias: `a${n}` }),
    canChangeLedgerGroupStatus: (u) => u.patch(`/${id}/status`, { is_active: true }),
    canDeleteLedgerGroups: (u) => u.delete(`/${id}`),
  };
  const plain = await signIn("Accounts");
  expect((await plain.get("/tree")).status).toBe(200);
  for (const attempt of Object.values(tries)) expect((await attempt(plain)).status).toBe(403);
  expect((await plain.put("/ledger-mapping")).status).toBe(403);
  for (const flag of Object.keys(tries)) {
    const one = await signIn("Accounts", { [flag]: true });
    for (const [other, attempt] of Object.entries(tries)) if (other !== flag) expect((await attempt(one)).status).toBe(403);
    expect((await tries[flag](one)).status).toBeLessThan(300);
  }
  for (const flag of ["canViewLedgerGroups", "canViewAccounts"]) expect((await (await signIn("Accounts", { [flag]: false })).get("/dropdown")).status).toBe(403);
  expect((await request(app).get("/api/ledger-groups")).status).toBe(401);
});

test("an admin's change waits for the super admin, who reads group names", async () => {
  const boss = await signIn("Admin User"), admin = await signIn("Admin User"), staff = await signIn("Accounts", { canEditLedgerGroups: true });
  await AppSetting.upsertSetting({ key: "edit_approval", value: { on: true, superAdmins: [String(boss.user._id)] } });
  const { id } = (await admin.post("", { group_name: "Tea", parent_group_id: await systemGroupId("14000") })).body.result;
  const asked = await admin.put(`/${id}`, { parent_group_id: await systemGroupId("12000"), group_name: "Tea and Milk" });
  expect([asked.status, asked.body.pendingApproval]).toEqual([202, true]);
  expect((await ChangeRequest.findOne({}).lean())).toMatchObject({ what: "Ledger group", name: "Tea", changes: [{ field: "Under group", from: "Indirect Expenses", to: "Direct Expenses" }, { field: "group name", from: "Tea", to: "Tea and Milk" }] });
  for (const call of [admin.delete(`/${id}`), admin.patch(`/${id}/status`, { is_active: false }), admin.put("/ledger-mapping")]) expect((await call).status).toBe(202);
  expect((await staff.put(`/${id}`, { alias: "x" })).status).toBe(403);
  expect((await boss.get(`/${id}`)).body.result).toMatchObject({ group_name: "Tea", is_active: true });
});

test("the account list names the group of each ledger", async () => {
  const boss = await signIn("Admin User");
  await require("../../src/services/masterListsService").add("ledger-accounts", { name: "Tea", Ledger_group_uuid: await systemGroupId("2020") });
  const { body } = await request(app).get("/api/accounts").set("Authorization", `Bearer ${boss.token}`);
  expect(body.accounts[0]).toMatchObject({ Account_name: "Tea", Account_type: "Asset", Ledger_group_name: "Cash-in-Hand", Ledger_group_path: "Current Assets > Cash-in-Hand" });
});
