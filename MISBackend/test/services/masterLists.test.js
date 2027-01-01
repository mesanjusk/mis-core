// Every master list can be added to, renamed, changed and cleared, and nothing
// that uses an entry is left behind.
const mongoose = require("mongoose");
require("../helpers/mongoSetup");
const lists = require("../../src/services/masterListsService");
const meanings = require("../../src/utils/listMeanings");
const registry = require("../../src/services/accountRegistry");
const { tierFor } = require("../../src/utils/roleHierarchy");
const { LISTS } = require("../../src/constants/masterLists");
const { ruleFor } = require("../../src/services/editApprovalService");
const posting = require("../../src/services/accountingPostingService");
const { prepareLedgerGroups } = require("../../src/services/ledgerGroupSeedService");
const { systemGroupId } = require("../../src/services/ledgerGroupHierarchy");
const m = (n) => require(`../../src/repositories/${n}`);
const row = async (kind, name) => (await lists.read(kind)).rows.find((r) => r.name === name);
const user = (User_name, User_group, n, more) => m("users").create({ User_name, User_group, Password: "x", Amount: 0, Mobile_number: `900000000${n}`, ...more });

beforeEach(() => { meanings.reset(); registry.invalidateCache(); });

test.each(Object.keys(LISTS))("%s: add, rename, delete, and a change waits for approval", async (kind) => {
  const first = { "user-groups": { accessAs: "Worker" }, "customer-groups": { purpose: "none" }, "payment-modes": { postsTo: "Bank" } }[kind] || {};
  if (kind === "ledger-accounts") { await prepareLedgerGroups(); first.Ledger_group_uuid = await systemGroupId("14000"); }
  const { id } = await lists.add(kind, { name: " My  Entry ", ...first });
  await expect(lists.add(kind, { name: "my entry", ...first })).rejects.toMatchObject({ statusCode: 409 });
  await lists.change(kind, id, { name: "Other Entry" });
  expect(await row(kind, "Other Entry")).toMatchObject({ id, used: 0 });
  for (const method of ["PUT", "DELETE"]) expect(ruleFor(method, `/masters/${kind}/${id}`)).toMatchObject({ id });
  await lists.remove(kind, id);
  expect(await row(kind, "Other Entry")).toBeUndefined();
  await expect(lists.remove(kind, id)).rejects.toMatchObject({ statusCode: 404 });
});

test("a renamed admin group keeps its rights and its people", async () => {
  await user("Boss", "Admin User", 1); await user("Ravi", " office user", 2);
  await lists.prepareMasterLists();
  const admins = await row("user-groups", "Admin User");
  expect(admins).toMatchObject({ used: 1, values: { accessAs: "Admin User" } });
  await lists.change("user-groups", admins.id, { name: "Owners Team" });
  expect((await m("users").findOne({ User_name: "Boss" })).User_group).toBe("Owners Team");
  expect(tierFor("Owners Team")).toBe(4);
  const staff = await row("user-groups", "Office User");
  await lists.change("user-groups", staff.id, { name: "Front Desk" });
  expect(tierFor("Front Desk")).toBe(2);
  expect(await m("users").countDocuments({ User_group: meanings.groupsWorkingAs(/^\s*Office User\s*$/i) })).toBe(1);
  expect((await m("users").findOne({ User_name: "Ravi" })).User_group).toBe("Front Desk");
});

test("the last admin cannot be taken away; new rights sign people in again", async () => {
  await user("Boss", "Admin User", 1); await user("Ravi", "Office User", 2);
  await lists.prepareMasterLists();
  const [admins, staff] = [await row("user-groups", "Admin User"), await row("user-groups", "Office User")];
  await expect(lists.change("user-groups", admins.id, { accessAs: "Worker" })).rejects.toMatchObject({ statusCode: 409 });
  await expect(lists.remove("user-groups", admins.id, staff.id)).rejects.toMatchObject({ statusCode: 409 });
  await expect(lists.remove("user-groups", staff.id)).rejects.toMatchObject({ statusCode: 409, inUse: true });
  await lists.remove("user-groups", staff.id, admins.id);
  expect(await m("users").findOne({ User_name: "Ravi" }).lean()).toMatchObject({ User_group: "Admin User", Session_version: 1 });
});

test("bank and payable customer groups work under any name", async () => {
  await lists.prepareMasterLists();
  await m("customer").create({ Customer_name: "HDFC", Customer_group: "Bank and Account", Mobile_number: "1" });
  await lists.change("customer-groups", (await row("customer-groups", "Bank and Account")).id, { name: "Our Banks" });
  expect(await m("customer").countDocuments({ Customer_group: meanings.customerGroupsFor("bank") })).toBe(1);
  expect(meanings.customerPurpose("our banks")).toBe("bank");
  await lists.change("customer-groups", (await row("customer-groups", "Account Payable")).id, { name: "Freelancers" });
  expect(meanings.customerGroupName("payable")).toBe("Freelancers");
});

test("item groups: items, rates, add-ons and sub groups follow a rename and a move", async () => {
  const { id } = await lists.add("item-groups", { name: "Banner" });
  await lists.add("item-groups", { name: "Vinyl", parentGroup_uuid: id });
  const other = await lists.add("item-groups", { name: "Cards" });
  await m("items").create({ Item_uuid: "i1", Item_name: "Flex", Item_group: "banner", workSteps: [{ name: "Print", vendorGroup: "Printing" }, { name: "Fit", vendorGroup: "Installation" }] });
  await m("itemOption").create({ optionUuid: "o1", name: "Eyelets", scope: "group", groupNames: ["Banner", "Cards"], choices: [{ choiceUuid: "c", label: "Yes", production: { executionMode: "vendor", vendorGroup: "Printing" } }] });
  await lists.change("item-groups", id, { name: "Flex Banner" });
  expect((await m("items").findOne()).Item_group).toBe("Flex Banner");
  expect([...(await m("itemOption").findOne()).groupNames].sort()).toEqual(["Cards", "Flex Banner"]);
  const sub = await m("itemgroup").findOne({ Item_group: "Vinyl" });
  expect(sub.parentGroup).toBe("Flex Banner");
  await expect(lists.remove("item-groups", id, other.id)).rejects.toMatchObject({ statusCode: 409 });
  await lists.remove("item-groups", sub.Item_group_uuid);
  await lists.remove("item-groups", id, other.id);
  expect((await m("items").findOne()).Item_group).toBe("Cards");
  expect([...(await m("itemOption").findOne()).groupNames]).toEqual(["Cards"]);
  // A name deep inside a list, and the code's own suggestion of it.
  await lists.prepareMasterLists();
  await lists.change("vendor-services", (await row("vendor-services", "Printing")).id, { name: "Machine Printing" });
  expect((await m("itemOption").findOne()).choices[0].production.vendorGroup).toBe("Machine Printing");
  expect((await m("items").findOne()).workSteps.map((s) => s.vendorGroup)).toEqual(["Machine Printing", "Installation"]);
  expect(require("../../src/utils/workSteps").cleanWorkSteps(["Printing"])[0].vendorGroup).toBe("Machine Printing");
});

test("ledger accounts: entries and balance move with a delete, accounts MIS posts to are kept", async () => {
  await prepareLedgerGroups();
  const extra = { Ledger_group_uuid: await systemGroupId("14000") };
  const [rent, shop] = [await lists.add("ledger-accounts", { name: "Rent", ...extra }), await lists.add("ledger-accounts", { name: "Shop Rent", ...extra })];
  const cashAccount = await registry.resolve("Cash");
  const Journal_entry = [{ Account_id: rent.id, Account_name: "Rent", Type: "Debit", Amount: 500 }, { Account_id: cashAccount.uuid, Account_name: "Cash", Type: "Credit", Amount: 500 }];
  await m("transaction").create({ Transaction_uuid: "t1", Transaction_id: 1, Description: "June", Transaction_date: new Date(), Total_Debit: 500, Total_Credit: 500, Payment_mode: "Cash", Created_by: "x", Journal_entry });
  await registry.updateBalancesForJournal(Journal_entry);
  await lists.change("ledger-accounts", rent.id, { name: "Old Rent" });
  expect((await m("transaction").findOne()).Journal_entry.map((l) => l.Account_name)).toEqual(["Old Rent", "Cash"]);
  await expect(lists.remove("ledger-accounts", rent.id)).rejects.toMatchObject({ inUse: true });
  await lists.remove("ledger-accounts", rent.id, shop.id);
  expect((await m("transaction").findOne()).Journal_entry[0]).toMatchObject({ Account_id: shop.id, Account_name: "Shop Rent", Amount: 500 });
  expect((await m("accounts").findOne({ Account_uuid: shop.id })).Balance).toBe(500);
  const cash = await row("ledger-accounts", "Cash");
  await expect(lists.remove("ledger-accounts", cash.id, shop.id)).rejects.toMatchObject({ statusCode: 409 });
  await expect(lists.change("ledger-accounts", cash.id, { name: "Till" })).rejects.toMatchObject({ statusCode: 409 });
  await expect(lists.change("ledger-accounts", cash.id, { Ledger_group_uuid: await systemGroupId("2010") })).rejects.toMatchObject({ statusCode: 409 });
  await expect(lists.change("ledger-accounts", shop.id, { Account_type: "Income" })).rejects.toMatchObject({ statusCode: 400 });
  await lists.change("ledger-accounts", shop.id, { Ledger_group_uuid: await systemGroupId("15000") });
  expect((await m("accounts").findOne({ Account_uuid: shop.id }))).toMatchObject({ Balance: -500, Account_type: "Income", Normal_balance_side: "credit" });
});

test("one group of each use MIS needs stays", async () => {
  await lists.prepareMasterLists();
  const bank = await row("customer-groups", "Bank and Account");
  const other = await lists.add("customer-groups", { name: "Online Accounts", purpose: "none" });
  await expect(lists.remove("customer-groups", bank.id, other.id)).rejects.toMatchObject({ statusCode: 409 });
  await expect(lists.change("customer-groups", bank.id, { purpose: "none" })).rejects.toMatchObject({ statusCode: 409 });
  await lists.change("customer-groups", other.id, { purpose: "bank" });
  await lists.remove("customer-groups", bank.id, other.id);
  expect(meanings.customerGroupName("bank")).toBe("Online Accounts");
});

test("a payment mode is posted to the account chosen for it", async () => {
  await lists.prepareMasterLists();
  await lists.change("payment-modes", (await row("payment-modes", "UPI")).id, { name: "QR Code" });
  await lists.add("payment-modes", { name: "Card Machine", postsTo: "Bank" });
  expect(["QR Code", "card machine", "Cash"].map(posting.resolvePaymentAccountName)).toEqual(["UPI", "Bank", "Cash"]);
});

test("the first filling happens once, and names in use are always listed", async () => {
  await user("Boss", "Admin User", 1, { Allowed_Task_Groups: ["Pasting"] });
  await lists.prepareMasterLists();
  expect(await row("task-groups", "Pasting")).toMatchObject({ used: 1 });
  await lists.remove("payment-modes", (await row("payment-modes", "Cash")).id);
  await m("customer").create({ Customer_name: "Asha", Customer_group: "Schools", Mobile_number: "1" });
  await m("customer").create({ Customer_name: "Hold", Customer_group: "Temp", Mobile_number: "2" });
  expect(await lists.prepareMasterLists()).toBe(1);
  expect(await row("payment-modes", "Cash")).toBeUndefined();
  expect(await row("customer-groups", "Schools")).toMatchObject({ used: 1 });
  expect(await row("customer-groups", "Temp")).toBeUndefined();
  expect((await lists.overview()).find((l) => l.key === "users").count).toBe(1);
});

test("a vendor with work is kept, an unused one can go, the own workshop stays", async () => {
  await m("vendorLedger").collection.insertOne({ vendor_uuid: "v1", entry_uuid: "e1" });
  expect(await lists.vendorUses({ Vendor_uuid: "v1", Vendor_name: "Colour Lab" })).toMatch(/1 account entries/);
  expect(await lists.vendorUses({ Vendor_uuid: "v2", Vendor_name: "New" })).toBe("");
  expect(await lists.vendorUses({ Vendor_uuid: "v3", In_house: true })).toMatch(/own workshop/);
  expect(mongoose.connection.readyState).toBe(1);
});

test("the people responsible for a fixed task are chosen with the task", async () => {
  const [ravi, asha, pc] = [await user("Ravi", "Office User", 1, { User_uuid: "u-ravi" }), await user("Asha", "Office User", 2, { User_uuid: "u-asha" }), await user("PC 1", "Office User", 3, { User_uuid: "u-pc", Office_pc: true })];
  const has = async (u) => (await m("users").findById(u._id).lean()).Fixed_tasks || [];
  const { id } = await lists.add("fixed-tasks", { name: "Clean the machine", people: ["u-ravi"] });
  const shown = await lists.read("fixed-tasks");
  expect(shown.fields[0].options.map(([, name]) => name)).toEqual(["Asha", "Ravi"]);
  expect(shown.rows[0].values.people).toEqual(["u-ravi"]);
  await lists.change("fixed-tasks", id, { name: "Clean all machines", people: ["u-asha"] });
  expect([await has(ravi), await has(asha)]).toEqual([[], ["Clean all machines"]]);
  await lists.change("fixed-tasks", id, { name: "Clean machines" }); // the people stay
  expect(await has(asha)).toEqual(["Clean machines"]);
  for (const people of [["u-pc"], ["nobody"], "u-asha"]) await expect(lists.change("fixed-tasks", id, { people })).rejects.toMatchObject({ statusCode: 400 });
  expect(await has(pc)).toEqual([]);
  await lists.change("fixed-tasks", id, { people: [] });
  expect(await has(asha)).toEqual([]);
});
