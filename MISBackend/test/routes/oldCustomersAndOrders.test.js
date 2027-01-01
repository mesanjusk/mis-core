// Customers from the old MIS, and orders from the upload file.
require("../helpers/mongoSetup");
let mockGroup = "Admin User";
jest.mock("../../src/middleware/auth", () => ({ requireAuth: (req, _res, next) => { req.user = { userName: "Tester", userGroup: mockGroup }; next(); } }));
const express = require("express");
const mongoose = require("mongoose");
const request = require("supertest");
const Customers = require("../../src/repositories/customer");
const Customergroup = require("../../src/repositories/customergroup");
const VendorMaster = require("../../src/repositories/vendorMaster");
const Orders = require("../../src/repositories/order");
const Users = require("../../src/repositories/users");
const meanings = require("../../src/utils/listMeanings");
const { prepareLedgerGroups } = require("../../src/services/ledgerGroupSeedService");
const { partyGroupReader } = require("../../src/services/ledgerService");
const { loadHierarchy } = require("../../src/services/ledgerGroupHierarchy");
const { knownCompany } = require("../../src/services/companyContextService");
const { createOrder } = require("../../src/services/orderCreateService");
const { errorHandler } = require("../../src/middleware/errorHandler");

const app = express();
app.use(express.json());
app.use("/api/excel-upload", require("../../src/routes/ExcelUpload"));
app.use(errorHandler);
const bring = (save) => request(app).post("/api/excel-upload/old-customers").send({ save });
const upload = (orders, save) => request(app).post("/api/excel-upload").send({ openingDate: "2027-01-01", orders, save });
const ledgers = async () => {
  const groupOf = await partyGroupReader();
  return Object.fromEntries((await Customers.find({}).lean()).map((c) => [c.Customer_name, groupOf(c).name]));
};

let old;
beforeEach(async () => {
  mockGroup = "Admin User"; meanings.reset();
  await prepareLedgerGroups();
  await Customergroup.create(["Customer", "Account Payable"].map((Customer_group, i) => ({ Customer_group, Customer_group_uuid: `g${i}` })));
  old = mongoose.connection.useDb("old_mis", { useCache: true }).db;
  process.env.OLD_MONGO_URI = `mongodb://${mongoose.connection.host}:${mongoose.connection.port}/old_mis`;
  await old.collection("customers").insertMany([
    { Customer_uuid: "o1", Customer_name: "City  School", Customer_group: "Schools", Mobile_number: "9800000001", PartyRoles: ["customer"] },
    { Customer_uuid: "o2", Customer_name: "Ravi Binder", Customer_group: "Account Payable", Capabilities: ["postprint"] },
    { Customer_uuid: "o3", Customer_name: "Paper Mart", Customer_group: "Customer", PartyRoles: ["vendor"] },
    { Customer_uuid: "o4", Customer_name: "Cash", Customer_group: "Bank and Account" },
    { Customer_uuid: "o5", Customer_name: "HDFC", Customer_group: "Bank and Account" },
    { Customer_uuid: "o6", Customer_name: "city school", Customer_group: "Customer" },
    { Customer_uuid: "o7", Customer_name: "Here Already", Customer_group: "Customer", Mobile_number: "9800000007" },
    { Customer_uuid: "o8", Customer_name: "Same Number", Customer_group: "Customer", Mobile_number: "9800000009" },
  ]);
  await old.collection("vendor_masters").insertMany([{ Vendor_uuid: "v1", Vendor_name: "Foil House", Vendor_groups: ["Foil"] }, { Vendor_uuid: "v2", Vendor_name: "Our Workshop", In_house: true }]);
});
afterEach(async () => { await old.dropDatabase(); delete process.env.OLD_MONGO_URI; });

test("customers go under Sundry Debtors and vendors under Sundry Creditors, once", async () => {
  await Customers.create({ Customer_name: "Here already", Customer_group: "Customer" }, { Customer_name: "Other", Customer_group: "Customer", Mobile_number: "9800000009" });
  const look = (await bring(false)).body.result;
  expect(look.newGroups).toEqual(["Schools", "Bank and Account"]);
  expect(look.rows.map((r) => `${r.name}:${r.status}:${r.group}`)).toEqual(["City School:new:Sundry Debtors", "Ravi Binder:new:Sundry Creditors", "Paper Mart:new:Sundry Creditors", "Cash:new:Cash-in-Hand", "HDFC:new:Bank Accounts",
    "Here Already:update:Sundry Debtors", "Same Number:new:Sundry Debtors", "Foil House:new:Sundry Creditors"]);
  expect(await Customers.countDocuments()).toBe(2);

  expect((await bring(true)).body.result.rows.every((r) => r.status === "saved")).toBe(true);
  expect(await ledgers()).toEqual({ "Here already": "Sundry Debtors", Other: "Sundry Debtors", "City School": "Sundry Debtors", "Ravi Binder": "Sundry Creditors", "Paper Mart": "Sundry Creditors", Cash: "Cash-in-Hand", HDFC: "Bank Accounts", "Same Number": "Sundry Debtors", "Foil House": "Sundry Creditors" });
  expect(await Customers.findOne({ Customer_name: "City School" }).lean()).toMatchObject({ Customer_uuid: "o1", Customer_group: "Schools", Mobile_number: "9800000001", Opening_balance: 0 });
  expect(await Customers.findOne({ Customer_name: "Ravi Binder" }).lean()).toMatchObject({ PartyRoles: ["vendor"], Capabilities: ["postprint"], Tags: ["vendor"] });
  expect((await Customers.findOne({ Customer_name: "Here already" }).lean()).Mobile_number).toBe("9800000007");
  expect((await Customers.findOne({ Customer_name: "Same Number" }).lean()).Mobile_number).toBeUndefined();
  expect((await VendorMaster.find({}).lean()).map((v) => v.Vendor_name)).toEqual(["Foil House"]);

  expect((await bring(true)).body.result.rows.every((r) => r.status === "skip")).toBe(true);
  expect(await Customers.countDocuments()).toBe(9);
  expect(await old.collection("customers").countDocuments()).toBe(8);
});

test("a group chosen here stays, and a wrong or missing old address is explained", async () => {
  const tree = await loadHierarchy(await knownCompany());
  await Customers.create({ Customer_name: "Ravi Binder", Customer_group: "Customer", Ledger_group_uuid: tree.code("2040").group_uuid }, { Customer_name: "Paper Mart", Customer_group: "Customer" });
  await bring(true);
  expect(await ledgers()).toMatchObject({ "Ravi Binder": "Loans & Advances (Asset)", "Paper Mart": "Sundry Creditors" });
  process.env.OLD_MONGO_URI = `mongodb://${mongoose.connection.host}:${mongoose.connection.port}/${mongoose.connection.db.databaseName}`;
  expect((await bring(true)).status).toBe(409);
  delete process.env.OLD_MONGO_URI;
  expect((await bring(false)).body.message).toMatch(/OLD_MONGO_URI/);
  mockGroup = "Office User";
  expect((await bring(false)).status).toBe(403);
});

const rows = [
  { row: 2, type: "Order", number: 1, name: "City School", details: "Tag" },
  { row: 3, type: "Order", number: 2, name: "city school", details: "Envelope" },
  { row: 4, type: "Order", number: 5, name: "New Shop, Town", mobile: "9811111111, 9822222222", details: "Calendar" },
  { row: 5, type: "Order", number: 6, name: "New Shop (Town)", mobile: 9811111111 },
  { row: 6, type: "Enquiry", number: 1, name: "City School", details: "Tag" },
  { row: 7, type: "Order", number: 5, name: "Twice" },
  { row: 8, type: "Sale", name: "Wrong" },
];

test("orders and enquiries keep their numbers, and a second upload adds nothing", async () => {
  await Users.create({ User_name: "Sai", User_group: "Office User", Password: "x", Amount: 0, Mobile_number: "9000000001" });
  await Customers.create({ Customer_name: "City School", Customer_group: "Customer" }, { Customer_name: "New City", Customer_group: "Customer" });
  const look = (await upload(rows)).body.result.orders;
  expect(look.map((r) => r.status)).toEqual(["new", "new", "new", "new", "new", "error", "error"]);
  expect(await Orders.countDocuments()).toBe(0);

  const saved = (await upload(rows.slice(0, 3), true)).body.result.orders;
  expect(saved.map((r) => r.status)).toEqual(["saved", "saved", "saved"]);
  await upload(rows.slice(3, 5), true);
  const orders = await Orders.find({ Order_Number: { $gt: 0 } }).sort({ Order_Number: 1 }).lean();
  expect(orders.map((o) => [o.Order_Number, o.orderNote, o.stage])).toEqual([[1, "Tag", "new_design"], [2, "Envelope", "new_design"], [5, "Calendar · Other mobile: 9822222222", "new_design"], [6, "", "new_design"]]);
  // The fourth has the mobile number of the third, so it is the same customer.
  expect(orders[3].Customer_uuid).toBe(orders[2].Customer_uuid);
  expect(await Orders.findOne({ Enquiry_Number: 1 }).lean()).toMatchObject({ stage: "enquiry", orderNote: "Tag" });
  expect((await ledgers())["New Shop, Town"]).toBe("Sundry Debtors");

  expect((await upload(rows.slice(0, 5), true)).body.result.orders.map((r) => r.status)).toEqual(Array(5).fill("skip"));
  expect(await Customers.countDocuments()).toBe(3);
  // The next ones follow on.
  const { Customer_uuid } = orders[0];
  expect((await createOrder({ Customer_uuid, orderNote: "x" })).data.orderNumber).toBe(7);
  expect((await createOrder({ Customer_uuid, isEnquiry: true, orderNote: "y" })).data.result.Enquiry_Number).toBe(2);
  // A number of someone else is refused.
  expect((await upload([{ row: 2, number: 7, name: "Someone" }], true)).body.result.orders[0]).toMatchObject({ status: "error", message: expect.stringMatching(/already used/) });
});

test("the customers sheet puts each ledger under the group it names", async () => {
  const send = (customers, save) => request(app).post("/api/excel-upload").send({ openingDate: "2027-01-01", customers, save });
  const sheet = [
    { row: 2, name: "Asha", ledger: "sundry debtors", type: "Customer" }, { row: 3, name: "Ravi", ledger: "Sundry Creditors" },
    { row: 4, name: "Typed There", group: "Sundry Creditors" }, { row: 5, name: "Loan To A", ledger: "Loans & Advances (Asset)" },
    { row: 6, name: "Old File", group: "Customer" }, { row: 7, name: "Spelling", ledger: "Sundry Detors" }, { row: 8, name: "Nothing" }, { row: 9, name: "Rent", ledger: "Indirect Expenses" },
  ];
  const look = (await send(sheet)).body.result;
  expect(look.customers.map((r) => r.status)).toEqual(["new", "new", "new", "new", "new", "error", "error", "error"]);
  expect(look.customers[0].message).toBe("Under Sundry Debtors");
  expect(look.newGroups.customers).toEqual([]);
  await send(sheet.slice(0, 5), true);
  expect(await ledgers()).toEqual({ Asha: "Sundry Debtors", Ravi: "Sundry Creditors", "Typed There": "Sundry Creditors", "Loan To A": "Loans & Advances (Asset)", "Old File": "Sundry Debtors" });
  expect(await Customers.findOne({ Customer_name: "Ravi" }).lean()).toMatchObject({ Customer_group: "Account Payable", PartyRoles: ["vendor"], Ledger_group_uuid: "" });
});
