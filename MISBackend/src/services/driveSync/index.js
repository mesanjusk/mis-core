// Google Drive sync: a file in 0 Today is an enquiry, in 1 Month > Final an order,
// in 1 Month > Printing its job.
//
// It uses the folders the office already works in. It never moves or deletes a
// file; it only puts the MIS number in front of its name. Until the super admin
// starts it, it only shows what it would do.
const Orders = require("../../repositories/order");
const Customers = require("../../repositories/customer");
const Counter = require("../../repositories/counter");
const Files = require("../../repositories/driveWorkFile");
const { AppSetting } = require("../../repositories/appSetting");
const { isNewMis, isTestMode } = require("../../utils/testMode");
const { isClosedStage, ORDER_STAGES } = require("../../constants/orderStages");
const { isEnquiry } = require("../../utils/orderNumbers");
const meanings = require("../../utils/listMeanings");
const logger = require("../../utils/logger");
const { createOrder } = require("../orderCreateService");
const { updateOrderStage } = require("../orderLifecycleService");
const { syncOrderJobs } = require("../orderJobService");
const { getAuthorizedDriveClient } = require("../googleDriveOAuthService");
const { makePlan } = require("./plan");
const { readName, words } = require("./names");
const { readFolders, findFolders } = require("./folders");

const KEY = "drive_sync";
const INTAKE_KEY = "automatic_design_intake_v1";
const USER = "Google Drive";
const EVERY_MS = 2 * 60000;
const LEASE_MS = 10 * 60000;
// A file being named or saved on a PC is left alone until it has been still for this long.
const SETTLE_MS = 2 * 60000;
const RENAME_AFTER_MS = 15 * 60000;
const RENAME_RETRY_MS = 60 * 60000;
const refuse = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const DEFAULTS = { daily: "", archive: "", from: "2027-01-01", on: false, startedAt: null, lastRunAt: null, error: "" };
const load = async () => ({ ...DEFAULTS, ...(await AppSetting.getSetting(KEY, {})) });
const save = (changes) => AppSetting.updateOne({ key: KEY }, { $set: Object.fromEntries(Object.entries(changes).map(([k, v]) => [`value.${k}`, v])) }, { upsert: true });
const isOn = async () => Boolean((await AppSetting.getSetting(KEY, {}))?.on);

const connect = () => getAuthorizedDriveClient().catch((err) => {
  throw err.reconnectRequired || err.configurationRequired ? refuse(409, "Connect Google Drive first, in Test and go live.") : err;
});

// ---------- Folders ----------
async function checkFolder(drive, value, label) {
  const id = /\/folders\/([\w-]{10,})/.exec(String(value))?.[1] || (/^[\w-]{10,}$/.test(String(value).trim()) ? String(value).trim() : "");
  if (!id) throw refuse(400, `Paste the Google Drive link of ${label}.`);
  try {
    const { data } = await drive.files.get({ fileId: id, fields: "id,name,mimeType,trashed", supportsAllDrives: true });
    if (data.mimeType !== "application/vnd.google-apps.folder" || data.trashed) throw new Error("not a folder");
    return { id, name: data.name };
  } catch {
    throw refuse(400, `MIS cannot open the folder for ${label}. Share it, as Editor, with the Google account MIS is connected to.`);
  }
}

async function setFolders({ daily, archive, from } = {}) {
  if (!isNewMis()) throw refuse(409, "This is only for the new MIS.");
  if ((await load()).on) throw refuse(409, "Stop the sync before changing its folders.");
  const day = String(from || DEFAULTS.from);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw refuse(400, "Choose the first day to read.");
  const drive = await connect();
  const own = daily || archive ? { daily, archive } : await findFolders(drive);
  if (!own) throw refuse(404, "0 Today and 1 Month were not found in the connected Google account. Paste their links, or share the two folders with that account.");
  const [a, b] = [await checkFolder(drive, own.daily, "0 Today"), await checkFolder(drive, own.archive, "1 Month")];
  if (a.id === b.id) throw refuse(400, "These are the same folder.");
  await save({ daily: a.id, archive: b.id, dailyName: a.name, archiveName: b.name, from: day, error: "" });
}

/** The office's 3 Clients. The Design Board only shows it, so this can change while the sync runs. */
async function setClients({ link } = {}) {
  if (!isNewMis()) throw refuse(409, "This is only for the new MIS.");
  const folder = await checkFolder(await connect(), link, "3 Clients");
  const s = await load();
  if ([s.daily, s.archive].includes(folder.id)) throw refuse(400, "This is the folder of 0 Today or 1 Month. Paste the link of 3 Clients.");
  await save({ clients: folder.id, clientsName: folder.name });
}

// ---------- What is there ----------
async function look(drive, setting) {
  const seen = await readFolders(drive, setting);
  const ids = seen.files.map((f) => f.id);
  const [saved, orders, customers] = await Promise.all([
    Files.find({ $or: [{ driveFileId: { $in: ids } }, { orderUuid: { $gt: "" } }] }).lean(),
    Orders.find({ isTemporary: { $ne: true } }).select("Order_uuid Order_Number Enquiry_Number Customer_uuid orderNote stage driveFile.fileId driveWork").lean(),
    Customers.find({}).select("Customer_uuid Customer_name").lean(),
  ]);
  const records = new Map(saved.map((r) => [r.driveFileId, r]));
  const nameOf = new Map(customers.map((c) => [c.Customer_uuid, c.Customer_name]));
  const linked = new Set(saved.map((r) => r.orderUuid).filter(Boolean));
  const inFolders = new Set(ids);
  for (const o of orders) {
    // Saved just before the server stopped: the order knows its file, the link is missing.
    const id = o.driveFile?.fileId;
    if (id && inFolders.has(id) && !records.get(id)?.orderUuid) { records.set(id, { ...records.get(id), driveFileId: id, orderUuid: o.Order_uuid }); linked.add(o.Order_uuid); }
  }
  const entries = orders.map((o) => ({ ...o, customer: nameOf.get(o.Customer_uuid) || "", linked: linked.has(o.Order_uuid), open: !isClosedStage(o.stage) }));
  return { ...seen, records, orders, items: makePlan({ files: seen.files, entries, customers, records }) };
}

const labelOf = (o) => (isEnquiry(o) ? `E-${o.Enquiry_Number}` : String(o.Order_Number));

async function status({ read = false } = {}) {
  const s = await load();
  const out = {
    on: s.on, testing: isTestMode(), newMis: isNewMis(), from: s.from, startedAt: s.startedAt, lastRunAt: s.lastRunAt, error: s.error,
    folders: s.daily && s.archive ? { daily: { name: s.dailyName, link: `https://drive.google.com/drive/folders/${s.daily}` }, archive: { name: s.archiveName, link: `https://drive.google.com/drive/folders/${s.archive}` } } : null,
    clients: s.clients ? { name: s.clientsName, link: `https://drive.google.com/drive/folders/${s.clients}` } : null,
    items: null,
  };
  if (!read || !out.folders) return out;
  const { items, days, stages } = await look(await connect(), s);
  return {
    ...out, days, stages,
    items: items.map((i) => ({
      id: i.id, name: i.name, kind: i.kind, action: i.action, folder: i.files[0].folder, link: i.files[0].link, files: i.files.length, prints: i.prints.length,
      number: i.entry ? labelOf(i.entry) : "", customer: i.entry?.customer || i.customer?.Customer_name || "", newCustomer: Boolean(i.customer && !i.customer.Customer_uuid),
      work: i.entry ? i.entry.orderNote || "" : i.note, message: i.message, suggestions: i.suggestions, entries: i.entries, person: i.person || "",
    })),
  };
}

// ---------- Saving ----------
const TAKE = { final: 0, design: 1, print: 2 };
/** The file people open from the order: the design, wherever it is now. */
const mainFile = (files) => [...files].sort((a, b) => TAKE[a.kind] - TAKE[b.kind])[0];
const driveFileOf = (file) => ({ status: "created", fileId: file.id, name: file.name || file.label, webViewLink: file.link || null, createdAt: file.createdTime ? new Date(file.createdTime) : new Date() });

async function customerFor(customer) {
  if (customer.Customer_uuid) return customer.Customer_uuid;
  const name = customer.Customer_name.trim().replace(/\s+/g, " ");
  const same = await Customers.findOne({ Customer_name: new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i") }).lean();
  if (same) return same.Customer_uuid;
  await meanings.ensureFresh();
  return (await Customers.create({ Customer_name: name, Customer_group: meanings.customerGroupName("regular") })).Customer_uuid;
}

const fileLabel = (f) => ({ ...f, name: f.label });
const remember = (files, orderUuid) => Files.bulkWrite(files.map((f) => ({ updateOne: {
  filter: { driveFileId: f.id }, upsert: true, update: { $set: { orderUuid }, $setOnInsert: { nameKey: f.key } },
} })));

/** The print files of an order, as one job. */
function printOf(files) {
  const read = files.map((f) => readName(f.label));
  const amounts = [...new Set(read.map((r) => r.quantity).filter(Boolean))];
  return { files: files.length, quantity: amounts.length === 1 ? amounts[0] : 0, details: [...new Set(read.map((r) => r.details).filter(Boolean))].join(" | ").slice(0, 600) };
}

/** Brings one enquiry or order in line with where its files are. */
async function bring(item, { startedAt }) {
  const main = fileLabel(mainFile(item.files));
  const driveFile = driveFileOf(main);
  let order = item.entry && await Orders.findOne({ Order_uuid: item.entry.Order_uuid }).lean();
  let made = "";
  if (!order) {
    const Customer_uuid = await customerFor(item.customer);
    const isOrder = item.kind === "order";
    // The office numbered its first enquiries itself; those numbers stay.
    let number = 0;
    if (!isOrder && item.number && new Date(item.files[0].createdTime) < new Date(startedAt) && !await Orders.exists({ Enquiry_Number: item.number })) {
      const last = await Orders.findOne({ Enquiry_Number: { $gt: 0 } }).select("Enquiry_Number").sort({ Enquiry_Number: -1 }).lean();
      if (item.number <= Number(last?.Enquiry_Number || 0) + 50) number = item.number;
    }
    const { data } = await createOrder(
      { Customer_uuid, orderMode: "note", orderNote: item.note, isEnquiry: !isOrder, ...(isOrder ? { stage: "ready_to_print" } : {}) },
      { admin: true, user: USER, number, drive: { driveFile, driveWork: { folder: main.folder, waitPrint: isOrder } } },
    );
    if (!data.success) throw new Error(data.message);
    order = data.result;
    made = isOrder ? "order" : "enquiry";
  }
  await remember(item.files, order.Order_uuid);

  const set = {};
  if (order.driveFile?.fileId !== driveFile.fileId || order.driveFile?.name !== driveFile.name) set.driveFile = { ...order.driveFile, ...driveFile, error: null };
  if (order.driveWork?.folder !== main.folder) set["driveWork.folder"] = main.folder;
  const becomesOrder = isEnquiry(order) && item.kind === "order";
  if (becomesOrder && isClosedStage(order.stage)) throw refuse(409, `Enquiry ${labelOf(order)} is closed, but its file is in ${main.folder}. Open it again in MIS.`);
  if (becomesOrder) set["driveWork.waitPrint"] = true;
  if (Object.keys(set).length) await Orders.updateOne({ _id: order._id }, { $set: set });

  if (becomesOrder) {
    const now = new Date(), last = order.Status?.[order.Status.length - 1];
    await updateOrderStage({ orderId: String(order._id), stage: "ready_to_print", user: USER, statusEntry: {
      Task: "Design", Assigned: last?.Assigned || "None", AssignedType: last?.AssignedType || "user", AssignedBy: USER, Delivery_Date: order.dueDate || now, CreatedAt: now,
    } });
    made = "order";
  }
  order = await Orders.findById(order._id).lean();
  if (isEnquiry(order) || isClosedStage(order.stage)) return { order, made };

  const reach = async (stage) => {
    if (ORDER_STAGES.indexOf(order.stage) < ORDER_STAGES.indexOf(stage)) order = (await updateOrderStage({ orderId: String(order._id), stage, user: USER })).toObject();
  };
  const reached = order.driveWork?.reached || "";
  if (!reached && item.files.some((f) => f.area === "month")) {
    await reach("ready_to_print");
    await Orders.updateOne({ _id: order._id }, { $set: { "driveWork.reached": "final" } });
  }
  if (item.prints.length) {
    const print = printOf(item.prints);
    if (JSON.stringify(print) !== JSON.stringify(order.driveWork?.print || null)) {
      await Orders.updateOne({ _id: order._id }, { $set: { "driveWork.print": print, "driveWork.waitPrint": false } });
      await syncOrderJobs(order.Order_uuid, { user: USER });
    }
    if (reached !== "print") {
      await reach("print");
      await Orders.updateOne({ _id: order._id }, { $set: { "driveWork.reached": "print" } });
    }
  }
  return { order, made };
}

/** "17 Asha.cdr" becomes "E17 Asha.cdr", and "35 Asha.cdr" once it is order 35. */
async function rename(drive, item, order, records) {
  const prefix = isEnquiry(order) ? `E${order.Enquiry_Number}` : String(order.Order_Number);
  for (const file of item.files) {
    const old = records.get(file.id) || {};
    if (old.prefix === prefix || Date.now() - Date.parse(file.modifiedTime) < RENAME_AFTER_MS) continue;
    if (old.renameFailedAt && Date.now() - new Date(old.renameFailedAt) < RENAME_RETRY_MS) continue;
    const name = `${prefix} ${file.rest}${file.ext}`;
    try {
      if (name !== file.label) await drive.files.update({ fileId: file.id, requestBody: { name }, fields: "id", supportsAllDrives: true });
      await Files.updateOne({ driveFileId: file.id }, { $set: { prefix, renameFailedAt: null } });
    } catch (err) {
      await Files.updateOne({ driveFileId: file.id }, { $set: { renameFailedAt: new Date() } });
      logger.warn({ err: String(err.message).slice(0, 200) }, "[drive-sync] a file could not be renamed");
    }
  }
}

async function takeTurn() {
  const until = new Date(Date.now() + LEASE_MS);
  const { modifiedCount } = await AppSetting.updateOne(
    { key: KEY, "value.on": true, $or: [{ "value.leaseUntil": null }, { "value.leaseUntil": { $lt: new Date() } }] }, { $set: { "value.leaseUntil": until } });
  return modifiedCount ? until : null;
}

// What was brought in line already, so a quiet round asks the database nothing more.
const settled = new Map();
const signOf = (item) => JSON.stringify([item.entry?.Order_Number || 0, isClosedStage(item.entry?.stage), item.files.map((f) => [f.id, f.label, f.folder])]);

/** One round. Does nothing while the sync is off or another server is at it. */
async function run() {
  const turn = await takeTurn();
  if (!turn) return null;
  const done = { enquiry: 0, order: 0, failed: 0 };
  let error = "";
  try {
    const setting = await load();
    const drive = await connect();
    const { items, records, files } = await look(drive, setting);
    const still = new Set(files.filter((f) => Date.now() - Date.parse(f.modifiedTime) >= SETTLE_MS && Date.now() - Date.parse(f.createdTime) >= SETTLE_MS).map((f) => f.id));
    for (const item of items) {
      if (!["new", "link", "known"].includes(item.action)) continue;
      if (item.action === "new" && !item.files.every((f) => still.has(f.id))) continue;
      if (Date.now() > turn - 60000 || !await isOn()) break; // the rest in the next round
      const numbered = item.files.every((f) => records.get(f.id)?.prefix === (item.entry && (isEnquiry(item.entry) ? `E${item.entry.Enquiry_Number}` : String(item.entry.Order_Number))));
      if (item.action === "known" && numbered && settled.get(item.entry.Order_uuid) === signOf(item)) continue;
      try {
        const { order, made } = await bring(item, setting);
        if (made) done[made]++;
        await rename(drive, item, order, records);
        if (item.action === "known") settled.set(item.entry.Order_uuid, signOf(item));
      } catch (err) {
        done.failed++;
        error = error || (err.statusCode ? err.message : "Some files could not be saved. MIS tries again by itself.");
        logger.error({ err: String(err.message).slice(0, 300) }, "[drive-sync] a file could not be brought in");
      }
    }
    if (done.enquiry || done.order) logger.info(done, "[drive-sync] new work from Google Drive");
  } catch (err) {
    done.failed++;
    error = err.statusCode ? err.message : "Google Drive could not be read. MIS tries again by itself.";
    logger.warn({ err: String(err.message).slice(0, 300) }, "[drive-sync] round failed");
  }
  await save({ leaseUntil: null, error, ...(done.failed ? {} : { lastRunAt: new Date() }) });
  return done;
}

// ---------- The office ----------
/** The office says what a file is. */
async function choose({ id, type, value = "" } = {}, by = "") {
  const fileId = String(id || ""), answer = String(value || "").trim().slice(0, 120);
  if (!/^[\w-]{10,}$/.test(fileId) || !["", "customer", "newCustomer", "entry", "skip"].includes(type)) throw refuse(400, "This choice is not complete.");
  if (type === "customer" && !await Customers.exists({ Customer_uuid: answer })) throw refuse(400, "This customer is not in MIS.");
  if (type === "entry" && !await Orders.exists({ Order_uuid: answer })) throw refuse(400, "This enquiry or order is not in MIS.");
  if (type === "newCustomer" && !words(answer).length) throw refuse(400, "Type the customer's name.");
  if ((await Files.findOne({ driveFileId: fileId }).lean())?.orderUuid) throw refuse(409, "This file already has its enquiry or order. Reload the page.");
  await Files.updateOne({ driveFileId: fileId }, { $set: { choice: { type, value: answer, by } } }, { upsert: true });
}

/** The numbering of "MIS New" holds one order number for its next blank file. Nobody used it, so it is given back. */
async function giveBackNumber() {
  const slot = await AppSetting.getSetting(INTAKE_KEY, null);
  const number = Number(slot?.number || 0);
  if (!number || await Orders.exists({ Order_Number: { $gte: number } })) return;
  await Counter.updateOne({ _id: "order_number", seq: number }, { $set: { seq: number - 1 } });
  await AppSetting.updateOne({ key: INTAKE_KEY }, { $set: { "value.number": null, "value.fileId": null, "value.slotKey": null } });
}

async function start() {
  if (!isNewMis()) throw refuse(409, "This is only for the new MIS.");
  if (isTestMode()) throw refuse(409, "Go live first. Going live removes all enquiries and orders.");
  const s = await load();
  if (!s.daily || !s.archive) throw refuse(409, "Choose the folders first.");
  await connect();
  await save({ on: true, startedAt: s.startedAt || new Date(), error: "" });
  if (!s.lastRunAt) await giveBackNumber();
  // The first round can take minutes; the page shows its progress.
  run().catch((err) => logger.error({ err: err.message }, "[drive-sync] first round"));
}

async function stop() {
  await save({ on: false });
  // Orders that waited for a print file get their job the ordinary way.
  const waiting = await Orders.find({ "driveWork.waitPrint": true }).select("Order_uuid").lean();
  await Orders.updateMany({ "driveWork.waitPrint": true }, { $set: { "driveWork.waitPrint": false } });
  for (const o of waiting) await syncOrderJobs(o.Order_uuid, { user: USER });
}

function init() {
  if (!isNewMis()) return;
  const round = () => run().catch((err) => logger.error({ err: err.message }, "[drive-sync]"));
  setInterval(round, EVERY_MS).unref();
  round();
}

module.exports = { KEY, status, setFolders, setClients, choose, start, stop, run, init, isOn };
