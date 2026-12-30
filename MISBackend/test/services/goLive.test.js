// Testing the new MIS and then going live: what is added, what goes, what stays.
require("../helpers/mongoSetup");
const mongoose = require("mongoose");
const { randomUUID } = require("crypto");
jest.setTimeout(60000);

const mockFiles = { list: jest.fn(), create: jest.fn(), copy: jest.fn(), update: jest.fn() };
jest.mock("../../src/services/unifiedWhatsAppService", () => ({ sendWhatsAppText: jest.fn().mockResolvedValue({}) }));
jest.mock("../../src/utils/designCloudinary", () => ({ uploadBuffer: jest.fn(async () => ({ secure_url: "https://res.cloudinary.com/x/test.png", public_id: "p" })) }));
jest.mock("../../src/services/googleDriveOAuthService", () => ({
  getAuthorizedDriveClient: jest.fn(async () => ({ files: mockFiles })), getGoogleDriveConnectionStatus: jest.fn(async () => ({ connected: true })), isDriveAutomationEnabled: () => false, isGoogleAuthError: () => false,
}));

const goLive = require("../../src/services/goLiveService");
const samples = require("../../src/services/sampleDataService");
const { isTestMode } = require("../../src/utils/testMode");
const { AppSetting } = require("../../src/repositories/appSetting");
const Users = require("../../src/repositories/users");
const Orders = require("../../src/repositories/order");
const Items = require("../../src/repositories/items");
const Customers = require("../../src/repositories/customer");
const VendorMaster = require("../../src/repositories/vendorMaster");
const ItemPriceTable = require("../../src/repositories/itemPriceTable");
const ItemDesign = require("../../src/repositories/itemDesign");
const ProductionJob = require("../../src/repositories/productionJob");
const Transaction = require("../../src/repositories/transaction");
const Accounts = require("../../src/repositories/accounts");
const { postCustomerOpeningBalance } = require("../../src/services/customerOpeningBalanceService");
const { createOrder } = require("../../src/services/orderCreateService");

const web = () => mongoose.connection.db.collection("web_cart_orders");
beforeEach(async () => {
  Object.assign(process.env, { TEST_MODE: "true", DRIVE_DAILY_FOLDER_ID: "old-daily", DRIVE_ARCHIVE_FOLDER_ID: "old-month", DRIVE_TEMPLATE_FILE_ID: "old-blank" });
  let n = 0;
  mockFiles.create.mockReset().mockImplementation(async () => ({ data: { id: `f${++n}` } }));
  mockFiles.list.mockReset().mockResolvedValue({ data: { files: [] } });
  mockFiles.copy.mockReset().mockResolvedValue({ data: { id: "blank" } });
  mockFiles.update.mockReset().mockResolvedValue({ data: {} });
  await goLive.start();
});
afterAll(() => { for (const k of ["TEST_MODE", "DRIVE_DAILY_FOLDER_ID", "DRIVE_ARCHIVE_FOLDER_ID", "DRIVE_TEMPLATE_FILE_ID", "DRIVE_CLIENTS_FOLDER_ID", "DRIVE_TARGET_FOLDER_ID"]) delete process.env[k]; });

test("the Drive folders of the old MIS are never used", async () => {
  expect(process.env.DRIVE_DAILY_FOLDER_ID).toBeUndefined();
  await goLive.setupDrive();
  expect(process.env.DRIVE_DAILY_FOLDER_ID).toBe("f2");
  expect(process.env.DRIVE_TEMPLATE_FILE_ID).toBe("blank");
  const made = mockFiles.create.mock.calls.length;
  await goLive.setupDrive(); // a second press makes nothing twice
  expect(mockFiles.create).toHaveBeenCalledTimes(made);
  expect(JSON.stringify([mockFiles.create.mock.calls, mockFiles.update.mock.calls])).not.toContain("old-");
});

test("test data covers enquiries, orders and jobs, and is removed exactly", async () => {
  await Customers.create({ Customer_uuid: "real", Customer_name: "Real", Customer_group: "Customer" });
  await samples.addSamples("Boss");
  await expect(samples.addSamples("Boss")).rejects.toThrow("already there");
  expect(await Orders.countDocuments({ Enquiry_Number: { $gt: 0 }, Order_Number: { $not: { $gt: 0 } } })).toBe(2);
  const orders = await Orders.find({ Order_Number: { $gt: 0 } }).sort({ Order_Number: 1 }).lean();
  // The order follows its jobs: printing done, frame next; all done, ready.
  expect(orders.map((o) => o.stage)).toEqual(["new_design", "fitting", "ready"]);
  expect(await ItemDesign.countDocuments({ "photos.1": { $exists: true } })).toBe(7);
  // sanjusk.in shows a price only when the customer has something to choose.
  const tables = await ItemPriceTable.find({}).lean();
  expect(tables.map((t) => t.options.filter((o) => o.ask).length)).toEqual([1, 1, 1]);
  await samples.removeSamples();
  expect(await Promise.all([Orders, ProductionJob, Items, VendorMaster, ItemDesign].map((M) => M.countDocuments({ In_house: { $ne: true } })))).toEqual([0, 0, 0, 0, 0]);
  expect(await Customers.distinct("Customer_name")).toEqual(["Real"]);
});

test("going live removes the testing and keeps logins, customers, items and opening balances", async () => {
  await Users.create({ User_name: "Boss", User_group: "Admin User", Password: "x", Amount: 0, Mobile_number: "9000000011" });
  const real = randomUUID();
  await Customers.create({ Customer_uuid: real, Customer_name: "Real", Customer_group: "Customer" });
  await Items.create({ Item_uuid: "i", Item_name: "Real item", Item_group: "Cards" });
  await require("../../src/services/ledgerGroupSeedService").prepareLedgerGroups();
  await postCustomerOpeningBalance({ customerUuid: real, customerName: "Real", amount: 700, side: "debit" });
  await samples.addSamples("Boss");
  await createOrder({ Customer_uuid: real, orderMode: "note", orderNote: "try" }, { user: "Boss" });
  await Transaction.create({ Transaction_uuid: randomUUID(), Transaction_id: 50, Transaction_date: new Date(), Total_Debit: 5, Total_Credit: 5, Payment_mode: "Cash", Created_by: "x", Description: "try", Journal_entry: [{ Account_id: randomUUID(), Type: "Debit", Amount: 5 }, { Account_id: randomUUID(), Type: "Credit", Amount: 5 }] });
  await web().insertMany([{ orderUuid: "real", mis: { orderUuid: "x" } }, { orderUuid: "try", mis: { orderUuid: "y" } }]);
  await goLive.setupDrive();

  await expect(goLive.requestGoLive({ word: "yes" })).rejects.toThrow("Type GO LIVE");
  await goLive.requestGoLive({ word: "go live", testWebsiteOrders: ["try"] }, "Boss");
  expect(await Orders.countDocuments({})).toBeGreaterThan(0); // nothing goes before the restart
  await goLive.start();

  expect(isTestMode()).toBe(false);
  expect(goLive.isClearing()).toBe(false);
  expect(await Promise.all([Orders, ProductionJob].map((M) => M.countDocuments({})))).toEqual([0, 0]);
  expect(await Transaction.distinct("Description")).toEqual(["Opening balance — Real"]);
  expect((await Accounts.findOne({ Account_name: "Opening Balance Equity" }).lean()).Balance).not.toBe(0);
  expect([await Users.countDocuments({}), await Customers.distinct("Customer_name"), await Items.distinct("Item_name")]).toEqual([1, ["Real"], ["Real item"]]);
  // The ledgers that stay still find their groups.
  expect(await require("../../src/repositories/ledgerGroup").countDocuments({})).toBe(28);
  expect(await web().find({}).project({ _id: 0 }).toArray()).toEqual([{ orderUuid: "real" }]);
  // Test files stay in the old folder, renamed; new folders are in use.
  expect(mockFiles.update.mock.calls[0][0]).toMatchObject({ fileId: "f1", requestBody: { name: expect.stringContaining("TEST") } });
  expect(process.env.DRIVE_DAILY_FOLDER_ID).not.toBe("f2");
  const { data } = await createOrder({ Customer_uuid: real, orderMode: "note", orderNote: "first" }, { user: "Boss" });
  expect(data.orderNumber).toBe(1);
  await expect(goLive.requestGoLive({ word: "GO LIVE" })).rejects.toThrow("already live");
  await expect(samples.addSamples()).rejects.toThrow("only be added while testing");
  await web().deleteMany({});
  expect((await AppSetting.getSetting("go_live")).pending).toBeNull();
});
