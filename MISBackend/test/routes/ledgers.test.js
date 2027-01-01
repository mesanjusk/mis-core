// Create Ledger: the group decides where a ledger is kept and who may add it.
require("../helpers/mongoSetup");
process.env.ACCESS_TOKEN_SECRET = "test-secret-not-a-real-key";
const express = require("express");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const Users = require("../../src/repositories/users");
const Customers = require("../../src/repositories/customer");
const Customergroup = require("../../src/repositories/customergroup");
const Accounts = require("../../src/repositories/accounts");
const Transaction = require("../../src/repositories/transaction");
const { prepareLedgerGroups } = require("../../src/services/ledgerGroupSeedService");
const { systemGroupId } = require("../../src/services/ledgerGroupHierarchy");
const { ledgerCategory } = require("../../src/services/ledgerGroupLedgerService");
const { knownCompany } = require("../../src/services/companyContextService");
const { errorHandler } = require("../../src/middleware/errorHandler");
const meanings = require("../../src/utils/listMeanings");
const registry = require("../../src/services/accountRegistry");

const app = express();
app.use(express.json());
app.use("/api/ledgers", require("../../src/routes/Ledgers"));
app.use("/api/customers", require("../../src/routes/Customer"));
app.use(errorHandler);

let n = 0;
async function signIn(User_group, permissions = {}) {
  n += 1;
  const user = await Users.create({ User_name: `L${n}`, User_group, Password: "x", Office_pc: true, Amount: 0, Mobile_number: `91000000${n}`, permissions });
  const token = jwt.sign({ id: String(user._id), sv: 0, scope: "office_pc" }, process.env.ACCESS_TOKEN_SECRET);
  return (method, url, body) => request(app)[method](`/api${url}`).set("Authorization", `Bearer ${token}`).send(body);
}
const add = (as, Ledger_name, Ledger_group_uuid, more = {}) => as("post", "/ledgers", { Ledger_name, Ledger_group_uuid, ...more });

beforeEach(async () => {
  meanings.reset(); registry.invalidateCache();
  await prepareLedgerGroups();
  await Customergroup.create(["Customer", "Account Payable", "Bank and Account", "Schools"].map((Customer_group, i) => ({ Customer_group, Customer_group_uuid: `g${i}` })));
});

test("the group decides what a ledger is", async () => {
  const boss = await signIn("Admin User");
  const customer = (await add(boss, "City School", await systemGroupId("2060"), { Customer_group: "Schools", GSTIN: "27abcde1234f1z5", State: "Maharashtra" })).body.result;
  expect(customer).toMatchObject({ kind: "customer", path: "Current Assets > Sundry Debtors" });
  expect(await Customers.findOne({ Customer_name: "City School" }).lean()).toMatchObject({ Customer_group: "Schools", GSTIN: "27ABCDE1234F1Z5", PartyRoles: ["customer"] });

  expect((await add(boss, "Paper Mart", await systemGroupId("3030"), { Capabilities: ["print"] })).body.result.kind).toBe("supplier");
  expect(await Customers.findOne({ Customer_name: "Paper Mart" }).lean()).toMatchObject({ Customer_group: "Account Payable", PartyRoles: ["vendor"], Capabilities: ["print"], Ledger_group_uuid: "" });

  const bank = (await add(boss, "HDFC Current", await systemGroupId("2010"), { Bank: { Account_number: "5010 0012", Ifsc: "hdfc0001234" } })).body.result;
  expect(bank.kind).toBe("bank");
  expect(await Customers.findOne({ Customer_name: "HDFC Current" }).lean()).toMatchObject({ Customer_group: "Bank and Account", Bank: { Account_number: "50100012", Ifsc: "HDFC0001234" } });
  expect(await ledgerCategory(await knownCompany(), bank.id)).toBe("BANK");

  const rent = (await add(boss, "Shop Rent", await systemGroupId("14000"), { Alias: "Rent" })).body.result;
  expect(rent.kind).toBe("account");
  expect(await Accounts.findOne({ Account_uuid: rent.id }).lean()).toMatchObject({ Account_type: "Expense", Normal_balance_side: "debit", Alias: "Rent" });
  expect(await Customers.exists({ Customer_name: "Shop Rent" })).toBeNull();
});

test("the opening balance is posted, on the usual side when none is chosen", async () => {
  const boss = await signIn("Admin User");
  const loan = (await add(boss, "Uncle Loan", await systemGroupId("6030"), { Opening_balance: 5000, Opening_balance_date: "2026-04-01" })).body.result;
  expect(loan.opening_balance_posted).toBe(true);
  const entry = await Transaction.findOne({ "Journal_entry.Account_id": loan.id }).lean();
  expect(entry.Journal_entry.find((l) => l.Account_id === loan.id)).toMatchObject({ Type: "Credit", Amount: 5000 });
  expect(entry.Customer_uuid).toBeFalsy();

  const party = (await add(boss, "Old Client", await systemGroupId("2060"), { Opening_balance: 700 })).body.result;
  const own = await Transaction.findOne({ Customer_uuid: party.id }).lean();
  expect(own.Journal_entry.find((l) => l.Account_id === party.id)).toMatchObject({ Type: "Debit", Amount: 700 });
  expect(await Customers.findOne({ Customer_uuid: party.id }).lean()).toMatchObject({ Opening_balance: 700, Opening_balance_type: "debit" });
});

test("one name is one ledger, and wrong details are refused", async () => {
  const boss = await signIn("Admin User");
  const debtors = await systemGroupId("2060"), expenses = await systemGroupId("14000");
  await add(boss, "Shop Rent", expenses);
  await add(boss, "City School", debtors, { Mobile_number: "9876543210" });
  expect((await add(boss, " city  SCHOOL ", debtors)).status).toBe(409);
  expect((await add(boss, "City School", expenses)).status).toBe(409);
  expect((await add(boss, "shop rent", debtors)).body.message).toMatch(/Indirect Expenses/);
  expect((await add(boss, "Other", debtors, { Mobile_number: "9876543210" })).status).toBe(409);
  for (const wrong of [{ GSTIN: "123" }, { PAN: "X" }, { GSTIN: "27ABCDE1234F1Z5", PAN: "ZZZZZ1234F" }, { Customer_group: "Bank and Account" }, { Customer_group: "Nothing" }, { Opening_balance: -1 }, { Is_system: true }]) {
    expect((await add(boss, "Wrong One", debtors, wrong)).status).toBe(400);
  }
  expect((await add(boss, "Wrong One", "lg_nothing")).status).toBe(400);
  expect(await Customers.countDocuments({ Customer_name: "Wrong One" })).toBe(0);
});

test("staff add parties; other ledgers need the right", async () => {
  const office = await signIn("Office User", { canPostTransactions: false });
  const form = (await office("get", "/ledgers/form")).body.result;
  expect(form).toMatchObject({ may_add_accounts: false, may_post_opening_balance: false });
  expect(new Set(form.groups.map((g) => g.kind))).toEqual(new Set(["customer", "supplier", "bank", "cash"]));
  expect(form.categories.find((c) => c.name === "Schools")).toBeTruthy();
  const debtors = await systemGroupId("2060"), expenses = await systemGroupId("14000");
  expect((await add(office, "Walk In", debtors)).status).toBe(201);
  expect((await add(office, "Tea", expenses)).status).toBe(403);
  expect((await add(office, "Second", debtors, { Opening_balance: 5 })).status).toBe(403);
  const books = await signIn("Accounts", { canEditLedgerGroups: true });
  expect((await add(books, "Tea", expenses)).status).toBe(201);
});

test("an existing party can be moved to another group, and lists leave bank details out", async () => {
  const boss = await signIn("Admin User");
  const debtors = await systemGroupId("2060"), loans = await systemGroupId("2040");
  await add(boss, "Staff Ravi", debtors, { PAN: "ABCDE1234F", Bank: { Account_number: "123" } });
  const { _id } = await Customers.findOne({ Customer_name: "Staff Ravi" }).lean();
  const base = { Customer_name: "Staff Ravi", Customer_group: "Customer", PartyRoles: ["customer"] };
  expect((await boss("get", `/customers/${_id}`)).body.result).toMatchObject({ Ledger_group_now: debtors, PAN: "ABCDE1234F" });
  expect((await boss("put", `/customers/update/${_id}`, { ...base, Ledger_group_uuid: loans, State: "Goa" })).status).toBe(200);
  const row = (await boss("get", "/customers/GetCustomerReport")).body.result[0];
  expect(row).toMatchObject({ Ledger_group_name: "Loans & Advances (Asset)", State: "Goa" });
  expect(row.PAN).toBeUndefined(); expect(row.Bank).toBeUndefined();
  // Without the field the group stays; a profit and loss group is refused.
  await boss("put", `/customers/update/${_id}`, base);
  expect((await Customers.findById(_id).lean()).Ledger_group_uuid).toBe(loans);
  expect((await boss("put", `/customers/update/${_id}`, { ...base, Ledger_group_uuid: await systemGroupId("14000") })).status).toBe(400);
});
