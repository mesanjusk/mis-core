// Changes of the ledger groups on a replica set, as in production: all or
// nothing, and one at a time also when two servers make them.
const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server");
const LedgerGroup = require("../../src/repositories/ledgerGroup");
const Audit = require("../../src/repositories/ledgerGroupAudit");
const seeds = require("../../src/services/ledgerGroupSeedService");
const lists = require("../../src/services/masterListsService");
const { currentCompany } = require("../../src/services/companyContextService");
const { loadHierarchy } = require("../../src/services/ledgerGroupHierarchy");

let replSet, company;
const actor = { userName: "Boss", id: "1" };
const id = async (code) => (await loadHierarchy(company)).code(code).group_uuid;
const REPOSITORIES = path.join(__dirname, "../../src/repositories");
const models = fs.readdirSync(REPOSITORIES).map((file) => [path.join(REPOSITORIES, file), require(path.join(REPOSITORIES, file))]);
/** The service as a second server has it: the same database, its own queue. */
const server = () => {
  let service;
  jest.isolateModules(() => {
    jest.doMock("mongoose", () => mongoose);
    for (const [file, model] of models) jest.doMock(file, () => model);
    service = require("../../src/services/ledgerGroupService");
  });
  return service;
};

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(replSet.getUri());
}, 60000);
beforeEach(async () => { company = await currentCompany(); await seeds.initializeCompany(company); });
afterEach(async () => { jest.restoreAllMocks(); await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({}))); });
afterAll(async () => { await mongoose.disconnect(); await replSet?.stop(); });

test("two servers cannot make a circle or the same group together", async () => {
  const [one, two] = [server(), server()];
  expect(one).not.toBe(two);
  for (let round = 0; round < 4; round += 1) {
    const make = async (group_name) => one.create(company, { group_name, parent_group_id: await id("2060") }, actor);
    const a = await make(`A${round}`), b = await make(`B${round}`);
    const moves = await Promise.allSettled([one.update(company, a.id, { parent_group_id: b.id }, actor), two.update(company, b.id, { parent_group_id: a.id }, actor)]);
    expect(moves.map((m) => m.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(moves.find((m) => m.status === "rejected").reason.statusCode).toBe(400);
    const same = { group_name: `Same ${round}`, parent_group_id: await id("3030") };
    expect((await Promise.allSettled([one.create(company, same, actor), two.create(company, same, actor)])).filter((m) => m.status === "fulfilled")).toHaveLength(1);
  }
  const tree = await loadHierarchy(company);
  expect(tree.inOrder()).toHaveLength(tree.rows.length);
});

test("a move that fails half way leaves every group as it was", async () => {
  const service = server();
  const a = await service.create(company, { group_name: "Site Costs", parent_group_id: await id("12000") }, actor);
  await service.create(company, { group_name: "Fuel", parent_group_id: a.id }, actor);
  const before = await LedgerGroup.find({}).sort({ _id: 1 }).lean();
  const audits = await Audit.countDocuments();
  const create = Audit.create.bind(Audit);
  let calls = 0;
  jest.spyOn(Audit, "create").mockImplementation((...args) => { calls += 1; return calls === 2 ? Promise.reject(new Error("no space")) : create(...args); });
  await expect(service.update(company, a.id, { parent_group_id: await id("14000") }, actor)).rejects.toThrow("no space");
  expect(await LedgerGroup.find({}).sort({ _id: 1 }).lean()).toEqual(before);
  expect(await Audit.countDocuments()).toBe(audits);
});

test("a group cannot go while a ledger is put in it", async () => {
  const service = server();
  for (let round = 0; round < 4; round += 1) {
    const g = await service.create(company, { group_name: `G${round}`, parent_group_id: await id("14000") }, actor);
    const [gone, added] = await Promise.allSettled([service.remove(company, g.id, actor), lists.add("ledger-accounts", { name: `Ledger ${round}`, Ledger_group_uuid: g.id })]);
    expect([gone.status, added.status].sort()).toEqual(["fulfilled", "rejected"]);
  }
});
