// The new MIS: the Design Board shows the office's 0 Today next to the folder MIS made itself.
require("../helpers/mongoSetup");
const express = require("express");
const request = require("supertest");

const FOLDER = "application/vnd.google-apps.folder";
const mockTree = new Map();
const mockDrive = { files: {
  list: jest.fn(async ({ q }) => ({ data: { files: [...mockTree.values()].filter((f) => q.includes(`'${f.parents[0]}' in parents`) && (!q.includes("mimeType") || f.mimeType === FOLDER)) } })),
  get: jest.fn(async ({ fileId }) => ({ data: mockTree.get(fileId) })),
  update: jest.fn(async () => ({ data: {} })),
} };
jest.mock("../../src/services/googleDriveOAuthService", () => ({ getAuthorizedDriveClient: jest.fn(async () => mockDrive), isGoogleAuthError: () => false, isDriveAutomationEnabled: () => false, copyOrderTemplateFileOAuth: jest.fn() }));
jest.mock("../../src/services/unifiedWhatsAppService", () => ({ sendWhatsAppText: jest.fn().mockResolvedValue({}) }));
jest.mock("../../src/middleware/auth", () => ({ requireAuth: (req, _res, next) => { req.user = { userName: "Asha" }; next(); } }));
jest.mock("../../src/middleware/requirePermission", () => ({ requirePermission: () => (_req, _res, next) => next() }));

const { setTestSettings } = require("../../src/utils/testMode");
const { AppSetting } = require("../../src/repositories/appSetting");
const Orders = require("../../src/repositories/order");
const Customers = require("../../src/repositories/customer");
const DriveWorkFile = require("../../src/repositories/driveWorkFile");
const { boardFiles, forgetBoard } = require("../../src/services/designFiles/board");

const app = express();
app.use(express.json());
app.use("/api/design-files", require("../../src/routes/DesignFiles"));

const put = (id, name, parent, mimeType = "image/x-coreldraw") => mockTree.set(id, { id, name, parents: [parent], mimeType });
const useOffice = () => AppSetting.upsertSetting({ key: "drive_sync", value: { daily: "office", archive: "month" } });
const order = (Order_uuid, more) => Orders.create({ Order_uuid, Customer_uuid: "c1", orderNote: "Card", ...more });
const scan = async () => Object.fromEntries((await request(app).get("/api/design-files/scan")).body.files.map((f) => [f.fileId, f]));

beforeEach(() => {
  Object.assign(process.env, { TEST_MODE: "true", DRIVE_DAILY_FOLDER_ID: "own" });
  setTestSettings({ live: true });
  forgetBoard();
  mockTree.clear();
  jest.clearAllMocks();
  put("own-new", "1 New Design", "own", FOLDER); put("office-new", "1.New Design", "office", FOLDER); put("office-old", "2.Old Design", "office", FOLDER);
  put("f-own", "5 Own.cdr", "own-new"); put("f-office", "5 Asha Rane Card.cdr", "office-new"); put("f-linked", "E17 Mohan Card.cdr", "office-old");
});
afterAll(() => { delete process.env.TEST_MODE; delete process.env.DRIVE_DAILY_FOLDER_ID; setTestSettings({ live: false }); });

test("files of 0 Today are on the board once its link is saved", async () => {
  expect(Object.keys(await scan())).toEqual(["f-own"]);
  expect((await request(app).get("/api/design-files/config-check")).body).toMatchObject({ configured: true, officeFolderMissing: true });
  await useOffice();
  expect(Object.keys(await scan()).sort()).toEqual(["f-linked", "f-office", "f-own"]);
  expect((await boardFiles()).map((f) => f.fileId).sort()).toEqual(["f-linked", "f-office", "f-own"]);
  delete process.env.DRIVE_DAILY_FOLDER_ID;
  expect((await request(app).get("/api/design-files/config-check")).body).toMatchObject({ configured: true, officeFolderMissing: false });
  expect(Object.keys(await scan()).sort()).toEqual(["f-linked", "f-office"]);
});

test("while testing the office's folder is not read", async () => {
  await useOffice();
  setTestSettings({ live: false });
  expect(Object.keys(await scan())).toEqual(["f-own"]);
});

test("a number in an office file's name is not taken for an order of this MIS, and its stage is left alone", async () => {
  await useOffice();
  await Customers.create({ Customer_uuid: "c1", Customer_name: "Mohan", Customer_group: "Customer" });
  await order("o5", { Order_Number: 5, stage: "hold" });
  await order("e17", { Enquiry_Number: 17, stage: "enquiry" });
  await DriveWorkFile.create({ driveFileId: "f-linked", orderUuid: "e17" });
  const files = await scan();
  expect(files["f-own"]).toMatchObject({ matched: true, orderUuid: "o5" });
  expect(files["f-office"]).toMatchObject({ matched: false, orderNumber: null, officeFile: true });
  expect(files["f-linked"]).toMatchObject({ matched: true, orderUuid: "e17", enquiryLabel: "E-17", customerName: "Mohan", orderStage: "enquiry" });
  const enquiry = await Orders.findOne({ Order_uuid: "e17" }).lean();
  expect(enquiry.stage).toBe("enquiry");
  expect(enquiry.Order_Number).toBeUndefined();
  expect((await request(app).get("/api/design-files/order/e17")).body.files.map((f) => f.fileId)).toEqual(["f-linked"]);
});

test("linking and assigning an office file does not rename it; the sync knows the link", async () => {
  await useOffice();
  await order("o9", { Order_Number: 9, stage: "new_design" });
  const party = await Customers.create({ Customer_uuid: "p1", Customer_name: "Ramesh", Customer_group: "Account Payable" });
  expect((await request(app).post("/api/design-files/link-order").send({ fileIds: ["f-office"], orderUuid: "o9", files: [{ fileId: "f-office", fileName: "5 Asha Rane Card.cdr" }] })).status).toBe(200);
  expect((await request(app).post("/api/design-files/assign").send({ fileId: "f-office", fileName: "5 Asha Rane Card.cdr", assigneeId: String(party._id) })).status).toBe(200);
  expect(mockDrive.files.update).not.toHaveBeenCalled();
  expect((await DriveWorkFile.findOne({ driveFileId: "f-office" })).orderUuid).toBe("o9");
  expect((await scan())["f-office"]).toMatchObject({ orderNumber: 9, assignedToName: "Ramesh" });
});
