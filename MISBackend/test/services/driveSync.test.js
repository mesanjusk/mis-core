// Google Drive folders of the office: 0 Today = enquiry, 1 Month/Final = order, Printing = job.
require("../helpers/mongoSetup");
jest.setTimeout(60000);

const FOLDER = "application/vnd.google-apps.folder";
const mockTree = new Map();
const mockDrive = { files: {
  list: jest.fn(async ({ q }) => ({ data: { files: [...mockTree.values()].filter((f) => f.parents.some((p) => q.includes(`'${p}' in parents`)) || (/name = '0 Today'/.test(q) && ["0 Today", "1 Month"].includes(f.name))) } })),
  get: jest.fn(async ({ fileId }) => { if (!mockTree.has(fileId)) throw new Error("404"); return { data: mockTree.get(fileId) }; }),
  update: jest.fn(async ({ fileId, requestBody }) => { Object.assign(mockTree.get(fileId), requestBody); return { data: {} }; }),
} };
jest.mock("../../src/services/googleDriveOAuthService", () => ({ getAuthorizedDriveClient: jest.fn(async () => mockDrive), isGoogleAuthError: () => false, isDriveAutomationEnabled: () => false, copyOrderTemplateFileOAuth: jest.fn() }));
jest.mock("../../src/services/unifiedWhatsAppService", () => ({ sendWhatsAppText: jest.fn().mockResolvedValue({}) }));

const sync = require("../../src/services/driveSync");
const { readName } = require("../../src/services/driveSync/names");
const { findCustomer, personOf, workOf } = require("../../src/services/driveSync/plan");
const { setTestSettings } = require("../../src/utils/testMode");
const { AppSetting } = require("../../src/repositories/appSetting");
const Orders = require("../../src/repositories/order");
const Customers = require("../../src/repositories/customer");
const Counter = require("../../src/repositories/counter");
const Files = require("../../src/repositories/driveWorkFile");
const ProductionJob = require("../../src/repositories/productionJob");
const { createOrder } = require("../../src/services/orderCreateService");
const { updateOrderStage } = require("../../src/services/orderLifecycleService");

const OLD = new Date(Date.now() - 86400000).toISOString();
const put = (id, name, parent, mimeType = "image/x-coreldraw", time = OLD) => mockTree.set(id, { id, name, parents: [parent], mimeType, createdTime: time, modifiedTime: time, webViewLink: `https://drive/${id}` });
const dir = (id, name, parent) => put(id, name, parent, FOLDER);
const day = (d) => `${d.slice(8)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
const today = new Date().toISOString().slice(0, 10);
const customer = async (name) => (await Customers.create({ Customer_name: name, Customer_group: "Customer" })).Customer_uuid;
const byId = async (id) => Orders.findOne({ Order_uuid: (await Files.findOne({ driveFileId: id }))?.orderUuid }).lean();
const waitOn = async () => { for (let i = 0; i < 200; i++) { const s = await AppSetting.getSetting("drive_sync"); if (s.lastRunAt || s.error) return s; await new Promise((r) => setTimeout(r, 50)); } throw new Error("no round"); };
const begin = async () => { await sync.start(); return waitOn(); };

beforeEach(async () => {
  process.env.TEST_MODE = "true";
  setTestSettings({ live: true });
  mockTree.clear();
  mockDrive.files.update.mockClear();
  const month = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][Number(today.slice(5, 7)) - 1];
  dir("daily-folder", "0 Today", "work-folder"); dir("month-folder", "1 Month", "work-folder");
  dir("new-folder", "1.New Design", "daily-folder"); dir("old-folder", "2.Old Design", "daily-folder");
  dir("fin-folder", "5.Final", "daily-folder"); dir("prn-folder", "6.Printing", "daily-folder");
  dir("jan-folder", `${today.slice(5, 7)} ${month} ${today.slice(0, 4)}`, "month-folder");
  dir("day-folder", day(today), "jan-folder"); dir("dayfinal-folder", "Final", "day-folder"); dir("dayprint-folder", "Printing", "day-folder");
  await sync.setFolders({ from: "2020-01-01" });
});
afterAll(() => { delete process.env.TEST_MODE; setTestSettings({ live: false }); });

test("names are read", () => {
  expect(readName("17 Asha Rane Wedding Invitation 13 x 19 = 01    Back       300gsm.jpg")).toMatchObject({ number: 17, enquiry: false, title: "Asha Rane Wedding Invitation", quantity: 1, details: "13 x 19 = 01 Back 300gsm", ext: ".jpg" });
  expect(readName("E17 Asha Rane.cdr")).toMatchObject({ number: 17, enquiry: true, title: "Asha Rane" });
  expect(readName("8 x 12 Poster.cdr").number).toBe(0);
  expect(readName("1628 Asha Tag   Qty 2000.jpg")).toMatchObject({ title: "Asha Tag", quantity: 2000 });
  expect(readName("1737.cdr").blank).toBe(true);
  expect(personOf("Asha Rane Wedding Card")).toBe("Asha Rane");
  expect(personOf("Galaxy Computer Pamphlet")).toBe("Galaxy Computer");
  expect(workOf("Asha Rane Visiting Card", "Asha Rane")).toBe("Visiting Card");
});

test("a customer is taken only when it is certain", () => {
  const list = ["Asha Rane", "Asha Patil", "Thakkar", "Galaxy Computer Education"].map((n) => ({ Customer_uuid: n, Customer_name: n }));
  expect(findCustomer("Asha Rane Visiting Card", list).Customer_uuid).toBe("Asha Rane");
  expect(findCustomer("Thakkar Envelope", list).Customer_uuid).toBe("Thakkar");
  expect(findCustomer("Thakkar Mohan Envelope", list)).toBe(null);
  expect(findCustomer("Asha Visiting Card", list)).toBe(null);
  expect(findCustomer("Galaxy Computer Tirora Certificate", list)).toBe(null);
});

test("before it is started nothing is saved or renamed", async () => {
  await customer("Asha Rane");
  put("file-000001", "17 Asha Rane Wedding Invitation.cdr", "old-folder");
  put("file-000002", "Mohan Lal Banner 4 x 6.cdr", "new-folder");
  put("file-000003", "1737.cdr", "new-folder");
  put("file-000004", "Backup_of_17 Asha Rane Wedding Invitation.cdr", "old-folder");
  const { items } = await sync.status({ read: true });
  expect(items).toHaveLength(2);
  expect(items[0]).toMatchObject({ action: "new", kind: "enquiry", customer: "Asha Rane", work: "Wedding Invitation" });
  expect(items[1]).toMatchObject({ action: "ask", person: "Mohan Lal" });
  expect(await sync.run()).toBe(null);
  expect(await Orders.countDocuments({})).toBe(0);
  expect(mockDrive.files.update).not.toHaveBeenCalled();
});

test("one file goes from enquiry to order to job, without a second entry", async () => {
  await customer("Asha Rane");
  put("file-000001", "17 Asha Rane Wedding Invitation.cdr", "old-folder");
  expect((await begin()).error).toBe("");
  let order = await byId("file-000001");
  expect(order).toMatchObject({ Enquiry_Number: 17, stage: "enquiry", orderNote: "Wedding Invitation", driveWork: { folder: "2.Old Design" } });
  expect(order.Order_Number).toBeUndefined();
  expect(mockTree.get("file-000001").name).toBe("E17 Asha Rane Wedding Invitation.cdr");

  mockTree.get("file-000001").parents = ["dayfinal-folder"];
  await sync.run();
  order = await byId("file-000001");
  expect(order).toMatchObject({ Enquiry_Number: 17, Order_Number: 1, stage: "ready_to_print" });
  expect(await ProductionJob.countDocuments({})).toBe(0);
  expect(mockTree.get("file-000001").name).toBe("1 Asha Rane Wedding Invitation.cdr");

  put("file-000002", "1 Asha Rane Wedding Invitation 13 x 19 = 25 Front 300gsm.jpg", "dayprint-folder");
  put("file-000003", "1 Asha Rane Wedding Invitation 13 x 19 = 25 Back 300gsm.jpg", "dayprint-folder");
  await sync.run();
  await sync.run();
  expect(await Orders.countDocuments({})).toBe(1);
  const jobs = await ProductionJob.find({}).lean();
  expect(jobs).toHaveLength(1);
  expect(jobs[0]).toMatchObject({ job_number: 1, order_number: 1, quantity: 25 });
  expect(jobs[0].print_details).toContain("300gsm");
  expect((await byId("file-000001")).stage).toBe("print");
  expect((await byId("file-000003")).Order_Number).toBe(1);

  // Staff move the order on; its files do not pull it back.
  await updateOrderStage({ orderId: String(order._id), stage: "ready" });
  put("file-000004", "1 Asha Rane Wedding Invitation 13 x 19 = 25 Inside 300gsm.jpg", "dayprint-folder");
  await sync.run();
  expect((await byId("file-000004")).stage).toBe("ready");
});

test("enquiries and orders entered before are linked, not entered again", async () => {
  const enter = async (name, note, isEnquiry, number) => createOrder({ Customer_uuid: await customer(name), orderNote: note, isEnquiry }, { number });
  await enter("Lotus – Dr. Mehta", "8×12 Design", false, 4);
  await enter("Lotus", "Tag", false, 2);
  await enter("Ravi Book House", "Book", false, 17);
  await enter("Asha Rane", "Wedding Invitation", true, 17);
  put("file-000001", "1720 Lotuss Dr. Mehta 8 x 12.cdr", "fin-folder");
  put("file-000002", "1628 Lotus Tag.cdr", "fin-folder");
  put("file-000003", "17 Asha Rane Wedding Invitation 1.cdr", "old-folder");
  put("file-000004", "1628 Lotus Tag   Qty 2000.jpg", "prn-folder");
  await begin();
  expect((await byId("file-000001")).Order_Number).toBe(4);
  expect((await byId("file-000002")).Order_Number).toBe(2);
  expect((await byId("file-000004")).Order_Number).toBe(2);
  expect((await byId("file-000003")).Enquiry_Number).toBe(17);
  expect(await Orders.countDocuments({})).toBe(4);
  expect(mockTree.get("file-000002").name).toBe("2 Lotus Tag.cdr");
  expect(await ProductionJob.countDocuments({})).toBe(3); // made when the orders were entered
});

test("what is not certain waits for the office", async () => {
  await customer("Asha Patil");
  put("file-000001", "3 Asha Card.cdr", "new-folder");
  put("file-000002", "4 Sample Colours.cdr", "new-folder");
  await begin();
  expect(await Orders.countDocuments({})).toBe(0);
  const { items } = await sync.status({ read: true });
  expect(items[0].suggestions[0].name).toBe("Asha Patil");
  await sync.choose({ id: "file-000001", type: "newCustomer", value: "Asha Rane" }, "Boss");
  await sync.choose({ id: "file-000002", type: "skip" }, "Boss");
  await sync.run();
  expect(await byId("file-000001")).toMatchObject({ Enquiry_Number: 3 });
  expect(await Customers.countDocuments({ Customer_name: "Asha Rane" })).toBe(1);
  expect(await Orders.countDocuments({})).toBe(1);
  await expect(sync.choose({ id: "file-000001", type: "skip" })).rejects.toThrow("already has");
});

test("a file straight in Final is an order; a copy, a file in use and old days are safe", async () => {
  await customer("Asha Rane");
  await customer("Mohan Lal");
  dir("lastyear-folder", "31.12.2019", "jan-folder"); dir("oldfinal-folder", "Final", "lastyear-folder");
  put("file-000009", "900 Asha Rane Banner.cdr", "oldfinal-folder");
  put("file-000001", "Asha Rane Banner.cdr", "dayfinal-folder");
  put("file-000002", "Mohan Lal Poster.cdr", "new-folder", undefined, new Date().toISOString());
  await begin();
  expect(await Orders.countDocuments({})).toBe(1);
  expect(await byId("file-000001")).toMatchObject({ Order_Number: 1, stage: "ready_to_print" });
  put("file-000003", "1 Asha Rane Banner.cdr", "new-folder"); // copied back to work on it
  await sync.run();
  expect((await byId("file-000003")).Order_Number).toBe(1);
  expect(await Orders.countDocuments({})).toBe(1);
});

test("it starts only when MIS is live, and uses no number kept for a blank file", async () => {
  setTestSettings({ live: false });
  await expect(sync.start()).rejects.toThrow("Go live first");
  setTestSettings({ live: true });
  await customer("Asha Rane");
  await Counter.create({ _id: "order_number", seq: 1 });
  await AppSetting.upsertSetting({ key: "automatic_design_intake_v1", value: { enabled: true, number: 1, fileId: "blank" } });
  put("file-000001", "Asha Rane Banner.cdr", "dayfinal-folder");
  await begin();
  expect((await byId("file-000001")).Order_Number).toBe(1);
  await expect(sync.setFolders({})).rejects.toThrow("Stop the sync");
  await sync.stop(); // the order waited for a print file; now it gets its job
  expect(await ProductionJob.countDocuments({})).toBe(1);
});

test("the office's 3 Clients is saved on its own, also while the sync runs", async () => {
  dir("clients-folder", "3 Clients", "work-folder");
  await AppSetting.updateOne({ key: "drive_sync" }, { $set: { "value.on": true } });
  await expect(sync.setClients({ link: "month-folder" })).rejects.toThrow("0 Today or 1 Month");
  await expect(sync.setClients({ link: "" })).rejects.toThrow("Paste the Google Drive link");
  await sync.setClients({ link: "https://drive.google.com/drive/folders/clients-folder?usp=sharing" });
  expect((await sync.status()).clients).toMatchObject({ name: "3 Clients" });
  expect((await AppSetting.getSetting("drive_sync"))).toMatchObject({ daily: "daily-folder", archive: "month-folder", clients: "clients-folder" });
});
