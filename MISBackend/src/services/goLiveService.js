// The new MIS from testing to live (Admin > Test and go live).
//
// While testing, this MIS has its own database. Google Drive is used only in the
// folders made here, never in those of the old MIS, and WhatsApp goes only to the
// test numbers. Going live removes everything entered while testing and ends
// test mode for good.
//
// The clearing happens when the server starts again: then no other job is
// running and no old number is remembered. Until it finished, the request stays
// saved, so a restart in between carries on.

const mongoose = require("mongoose");
const { AppSetting } = require("../repositories/appSetting");
const { isNewMis, isTestMode, setTestSettings } = require("../utils/testMode");
const logger = require("../utils/logger");

const KEY = "go_live";
const SAMPLE_KEY = "sample_data";
const ROOT_NAME = "MIS New";
const STAGE_FOLDERS = ["1 New Design", "2 Old Design", "3 Hold", "4 Ready2Print", "5 Final", "6 Printing", "7 Approval"];
const FOLDER = "application/vnd.google-apps.folder";
const DRIVE_ENV = ["DRIVE_DAILY_FOLDER_ID", "DRIVE_ARCHIVE_FOLDER_ID", "DRIVE_CLIENTS_FOLDER_ID", "DRIVE_TARGET_FOLDER_ID", "DRIVE_TEMPLATE_FILE_ID"];
const refuse = (statusCode, message) => Object.assign(new Error(message), { statusCode });

let state = { live: false, drive: false, whatsapp: false, testNumbers: [], folders: {} };
let oldTemplate = "";
let clearing = false;
let changed = () => {};

const load = async () => ({ live: false, drive: false, whatsapp: false, testNumbers: [], folders: {}, ...(await AppSetting.getSetting(KEY, {})) });

function apply(next) {
  state = next;
  setTestSettings({ live: Boolean(next.live), drive: Boolean(next.drive), whatsapp: Boolean(next.whatsapp), testNumbers: next.testNumbers || [] });
  const f = next.folders || {};
  const values = [f.daily, f.archive, f.clients, f.newDesign, f.template];
  // Without folders of its own this MIS has none; it never falls back to the old ones.
  DRIVE_ENV.forEach((name, i) => { if (values[i] && next.drive) process.env[name] = values[i]; else delete process.env[name]; });
}

async function save(changes) {
  const next = { ...(await load()), ...changes };
  await AppSetting.upsertSetting({ key: KEY, value: next, description: "New MIS: what is switched on while testing, and whether it is live." });
  apply(next);
  return next;
}

/** Runs once, after the database is connected and before any automatic job. */
async function start() {
  if (!isNewMis()) return;
  oldTemplate = oldTemplate || process.env.DRIVE_TEMPLATE_FILE_ID || "";
  // File numbers of the old MIS mean nothing here.
  delete process.env.DRIVE_INTAKE_RECOVERY_FROM;
  const own = process.env.RENDER_EXTERNAL_URL;
  if (own) {
    process.env.GOOGLE_REDIRECT_URI = `${own}/api/google-drive/callback`;
    process.env.GMAIL_REDIRECT_URI = `${own}/api/gmail/callback`;
  }
  apply(await load());
  if (!state.pending) return;
  clearing = true;
  try {
    await clearAndGoLive(state.pending);
  } catch (err) {
    logger.error({ err: err.message }, "[go-live] not finished");
    await save({ pending: null, error: "Going live was not finished. Nothing is lost; press the button again." });
  } finally { clearing = false; }
}

// ---------- Google Drive ----------
const drive = () => require("./googleDriveOAuthService").getAuthorizedDriveClient();

/** Makes the folders of this MIS. Folders made earlier are used again. */
async function setupDrive() {
  if (!isNewMis()) throw refuse(409, "This is only for the new MIS.");
  const client = await drive().catch(() => { throw refuse(409, "Connect Google Drive first."); });
  const folders = { ...(await load()).folders };
  // Lets this server write to Drive. Its folder settings are still empty.
  setTestSettings({ drive: true });
  try {
    const make = async (field, name, parent) => {
      if (folders[field]) return;
      const { data } = await client.files.create({ requestBody: { name, mimeType: FOLDER, ...(parent ? { parents: [parent] } : {}) }, fields: "id", supportsAllDrives: true });
      folders[field] = data.id;
      await AppSetting.updateOne({ key: KEY }, { $set: { "value.folders": folders } }, { upsert: true });
    };
    await make("root", ROOT_NAME);
    await make("daily", "Daily", folders.root);
    await make("archive", "1 Month", folders.root);
    await make("clients", "Clients", folders.root);
    await make("blank", "Blank design file", folders.root);
    for (const [i, name] of STAGE_FOLDERS.entries()) await make(i ? `stage${i + 1}` : "newDesign", name, folders.daily);
    if (!folders.template) folders.template = await blankFile(client, folders.blank);
    await save({ folders, drive: true, error: "" });
  } catch (err) {
    apply(await load());
    if (err.statusCode) throw err;
    logger.error({ err: String(err.message).slice(0, 300) }, "[go-live] Drive folders");
    throw refuse(502, "Google Drive did not make all the folders. Press the button again.");
  }
  changed();
}

/** The blank .cdr every new design starts from: one put in the folder, else a copy of the old MIS's. */
async function blankFile(client, folderId) {
  const { data } = await client.files.list({ q: `'${folderId}' in parents and trashed = false`, fields: "files(id,name)", supportsAllDrives: true, includeItemsFromAllDrives: true });
  const own = (data.files || []).find((f) => /\.cdr$/i.test(f.name));
  if (own) return own.id;
  if (!oldTemplate) return "";
  try {
    const { data: copy } = await client.files.copy({ fileId: oldTemplate, supportsAllDrives: true, requestBody: { name: "Blank.cdr", parents: [folderId] }, fields: "id" });
    return copy.id;
  } catch (err) {
    logger.warn({ err: String(err.message).slice(0, 200) }, "[go-live] the blank design file could not be copied");
    return "";
  }
}

// ---------- WhatsApp ----------
async function setWhatsApp({ on, numbers }) {
  const list = [...new Set((Array.isArray(numbers) ? numbers : String(numbers || "").split(/[,\n]/)).map((n) => String(n).replace(/\D/g, "").slice(-10)).filter(Boolean))];
  if (list.some((n) => n.length !== 10)) throw refuse(400, "Each test number needs 10 digits.");
  if (list.length > 20) throw refuse(400, "Up to 20 test numbers.");
  if (on && !list.length) throw refuse(400, "Add at least one test number.");
  await save({ whatsapp: Boolean(on), testNumbers: list });
  changed();
}

// ---------- Going live ----------
const WEBSITE_ORDERS = "web_cart_orders";
const websiteOrders = () => mongoose.connection.db.collection(WEBSITE_ORDERS);

/** Asks for it; the server then starts again and does it. */
async function requestGoLive({ word, keepCustomers = true, keepItems = true, testWebsiteOrders = [] } = {}, user = "") {
  if (!isTestMode()) throw refuse(409, "This MIS is already live.");
  if (String(word || "").trim().toUpperCase() !== "GO LIVE") throw refuse(400, "Type GO LIVE to confirm.");
  await save({ error: "", pending: { keepCustomers: keepCustomers !== false, keepItems: keepItems !== false, testWebsiteOrders: (Array.isArray(testWebsiteOrders) ? testWebsiteOrders : []).map(String).slice(0, 500), by: user, at: new Date() } });
}

// Never cleared: who may sign in, what they may do, and how MIS is set up.
const KEPT = new Set(["Users", "Usergroup", "AppSetting", "GoogleDriveToken", "GmailAccount", "Payment_mode", "Customergroup", "Taskgroup", "Itemgroup", "Accounts", "ListEntry", "LedgerGroup", "LedgerGroupAudit"]);
const CATALOGUE = ["Items", "ItemDesign", "ItemOption", "ItemPriceTable", "ItemWebProfile", "RateCard", "VendorMaster"];
// Settings that remember work, not choices.
const WORK_SETTINGS = ["automatic_design_intake_v1", "design_order_coverage", "scheduler_last_runs", "system_inbound_webhook_queue"];

async function clearAndGoLive({ keepCustomers, keepItems, testWebsiteOrders = [], by }) {
  const fs = require("fs"), path = require("path");
  const dir = path.join(__dirname, "../repositories");
  for (const file of fs.readdirSync(dir)) require(path.join(dir, file));

  await require("./sampleDataService").removeSamples();
  const kept = new Set([...KEPT, ...(keepItems ? CATALOGUE : []), ...(keepCustomers ? ["Customers"] : [])]);
  const Transaction = mongoose.model("Transaction"), VendorLedger = mongoose.model("VendorLedger");
  const removed = {};
  for (const name of mongoose.modelNames()) {
    if (kept.has(name) || name === "Transaction" || name === "VendorLedger") continue;
    removed[name] = (await mongoose.model(name).deleteMany({})).deletedCount;
  }
  await AppSetting.deleteMany({ key: { $in: WORK_SETTINGS } });

  // Opening balances of the parties that stay are real figures; the rest was testing.
  const customers = new Set((await mongoose.model("Customers").find({}).select("Customer_uuid").lean()).map((c) => c.Customer_uuid));
  const vendors = new Set((await mongoose.model("VendorMaster").find({}).select("Vendor_uuid").lean()).map((v) => v.Vendor_uuid));
  const stays = (t) => {
    const vendor = /^business:vendor_opening:?(?:vendor:)?(.*)$/.exec(t.Source || "");
    if (vendor) return vendors.has(vendor[1]);
    return t.Source === "opening:balance" && (!t.Customer_uuid || customers.has(t.Customer_uuid));
  };
  const opening = (await Transaction.find({ Source: /opening/ }).lean()).filter(stays);
  removed.Transaction = (await Transaction.deleteMany({ _id: { $nin: opening.map((t) => t._id) } })).deletedCount;
  removed.VendorLedger = (await VendorLedger.deleteMany({ $or: [{ entry_type: { $ne: "opening" } }, { vendor_uuid: { $nin: [...vendors] } }] })).deletedCount;
  await mongoose.model("Accounts").updateMany({}, { $set: { Balance: 0 } });
  const { updateBalancesForJournal } = require("./accountRegistry");
  for (const t of opening) await updateBalancesForJournal(t.Journal_entry || []);

  // Only the website orders ticked as tests go. The others, also one placed a
  // second ago, come in again as new enquiries.
  await websiteOrders().deleteMany({ orderUuid: { $in: testWebsiteOrders } });
  await websiteOrders().updateMany({}, { $unset: { mis: "" } });

  // Test design files stay in their own folder, out of the way of the new numbers.
  const { folders = {}, drive: driveOn } = state;
  await save({ folders: {}, drive: false });
  await save({ live: true, pending: null, whatsapp: true, liveAt: new Date(), liveBy: by || "", removed });
  logger.info({ removed }, "[go-live] test data removed; this MIS is live");
  if (!driveOn || !folders.root) return;
  try {
    const client = await drive();
    await client.files.update({ fileId: folders.root, requestBody: { name: `${ROOT_NAME} - TEST (can be deleted)` }, supportsAllDrives: true });
    await setupDrive();
  } catch (err) {
    logger.error({ err: err.message }, "[go-live] new Drive folders");
    await save({ error: "MIS is live, but its new Google Drive folders were not made. Press Make the folders." });
  }
}

async function status() {
  const saved = await load();
  const [sample, connection, whatsapp] = await Promise.all([
    AppSetting.getSetting(SAMPLE_KEY, null),
    require("./googleDriveOAuthService").getGoogleDriveConnectionStatus(),
    require("./sanjuskApiService").getPublicConfig(),
  ]);
  const count = (name) => mongoose.model(name).countDocuments();
  const [customers, items, orders, waiting] = await Promise.all([count("Customers"), count("Items"), count("Orders"),
    saved.live ? [] : websiteOrders().find({}).project({ _id: 0, orderUuid: 1, orderNumber: 1, createdAt: 1, "customer.name": 1, "mis.orderNumber": 1 }).sort({ createdAt: -1 }).limit(200).toArray()]);
  return {
    newMis: isNewMis(), testing: isTestMode(), goingLive: Boolean(saved.pending), liveAt: saved.liveAt || null, error: saved.error || "",
    sample: Boolean(sample), counts: { customers, items, orders },
    drive: { on: Boolean(saved.drive), connected: Boolean(connection.connected), account: connection.email || "", configured: Boolean(connection.oauthConfigured),
      redirect: process.env.GOOGLE_REDIRECT_URI || "", folder: saved.folders?.root ? `https://drive.google.com/drive/folders/${saved.folders.root}` : "", blankFile: Boolean(saved.folders?.template) },
    whatsapp: { on: Boolean(saved.whatsapp), numbers: saved.testNumbers || [], key: Boolean(whatsapp.apiKeyUsable) },
    websiteOrders: waiting.map((o) => ({ orderUuid: o.orderUuid, number: o.orderNumber || "", name: o.customer?.name || "", date: o.createdAt, mis: o.mis?.orderNumber || "" })),
  };
}

module.exports = {
  KEY, SAMPLE_KEY, start, setupDrive, setWhatsApp, requestGoLive, status,
  isClearing: () => clearing,
  opened: () => ({ live: !isNewMis() || Boolean(state.live), drive: Boolean(state.drive), whatsapp: Boolean(state.whatsapp) }),
  onChange: (run) => { changed = run; },
};
