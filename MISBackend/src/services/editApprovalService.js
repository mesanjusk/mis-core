// Who may edit: only admins, and an admin's edit waits until a super admin
// approves it. Adding something new and moving work along (stages, assigning,
// job done, confirming a bill, attendance, follow-ups) is not an edit.
//
// Super admins are chosen on the Approvals screen among the admins. Until one
// is chosen every admin counts as one, so nobody is locked out.
const mongoose = require("mongoose");
const Users = require("../repositories/users");
const ChangeRequest = require("../repositories/changeRequest");
const { AppSetting } = require("../repositories/appSetting");
const { tierFor, roleOf } = require("../utils/roleHierarchy");
const { approvalRules } = require("../constants/masterLists");
const { idToFilter } = require("../utils/orderHelpers");

const SETTING = "edit_approval";
const refuse = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const m = (name) => require(`../repositories/${name}`);
const byId = (...fields) => (id) => ({ $or: [...fields.map((f) => ({ [f]: id })), ...(mongoose.isValidObjectId(id) ? [{ _id: id }] : [])] });
const orderName = (o) => `${o.Order_Number ? `Order ${o.Order_Number}` : `Enquiry E-${o.Enquiry_Number}`}`;
const card = { model: null };

// [method, path under /api, what, { model, filter(id), name(doc), when(doc) }]
const RULES = [
  ["PUT", "/orders/updateOrder/:id", "Order", { model: "order", filter: idToFilter, name: orderName }],
  // Billing an order the first time is normal work; changing its bill is an edit.
  ["PUT", "/orders/updateDelivery/:id", "Bill of the order", { model: "order", filter: idToFilter, name: orderName, when: (o) => Boolean(o?.invoiceTxnUuid) }],
  ["DELETE", "/orders/bills/:id", "Delete bill", { model: "order", filter: idToFilter, name: orderName }],
  ["PATCH", "/orders/jobs/:id/cost", "Vendor bill of a job", { model: "productionJob", filter: byId("job_uuid"), name: (j) => `J-${j.job_number} ${j.vendor_name}`, from: { amount: "jobValue" } }],
  ["PUT", "/customers/update/:id", "Customer", { model: "customer", filter: byId("Customer_uuid"), name: (d) => d.Customer_name }],
  ["PATCH", "/customers/:id/email", "Customer email", { model: "customer", filter: byId("Customer_uuid"), name: (d) => d.Customer_name }],
  ["DELETE", "/customers/DeleteCustomer/:id", "Delete customer", { model: "customer", filter: byId("Customer_uuid"), name: (d) => d.Customer_name }],
  ["PUT", "/items/update/:id", "Item", { model: "items", filter: byId("Item_uuid"), name: (d) => d.Item_name }],
  ["PUT", "/items/work-steps/:id", "Work list of the item", { model: "items", filter: byId("Item_uuid"), name: (d) => d.Item_name, from: { steps: "workSteps" } }],
  ["DELETE", "/items/Delete/:id", "Delete item", { model: "items", filter: byId("Item_uuid"), name: (d) => d.Item_name }],
  ["PUT", "/itemgroup/rate-categories/:id", "Item group", { model: "itemgroup", filter: byId("Item_group_uuid"), name: (d) => d.Item_group, from: { name: "Item_group" } }],
  ["DELETE", "/itemgroup/rate-categories/:id", "Delete item group", { model: "itemgroup", filter: byId("Item_group_uuid"), name: (d) => d.Item_group }],
  ["PUT", "/item-designs/order", "Order of the designs", card],
  ["PUT", "/item-designs/:id", "Design", card],
  ["PUT", "/item-options/:id", "Add-on", { model: "itemOption", filter: byId("optionUuid"), name: (d) => d.name }],
  ["PUT", "/item-prices/for-item/:id", "Prices of the item", { model: "items", filter: byId("Item_uuid"), name: (d) => d.Item_name, from: {} }],
  ["PUT", "/website-items/:id/visibility", "Item on the website", { model: "items", filter: byId("Item_uuid"), name: (d) => d.Item_name, from: {} }],
  ["PUT", "/website-items/:id", "Website details", { model: "items", filter: byId("Item_uuid"), name: (d) => d.Item_name, from: {} }],
  ["PUT", "/rate-cards/wedding-cards/subcategories/:id", "Wedding card group", card],
  ["DELETE", "/rate-cards/wedding-cards/subcategories/:id", "Delete wedding card group", card],
  ["PATCH", "/rate-cards/wedding-cards/bulk", "Wedding cards", card],
  ["PATCH", "/rate-cards/wedding-cards/bulk-rows", "Wedding cards", card],
  ["DELETE", "/rate-cards/wedding-cards/:id/:code/images/:index", "Delete wedding card photo", card],
  ["PUT", "/rate-cards/wedding-cards/:id/:code", "Wedding card", card],
  ["DELETE", "/rate-cards/wedding-cards/:id/:code", "Delete wedding card", card],
  ["PUT", "/rate-cards/:id", "Rate", { model: "rateCard", filter: byId(), name: (d) => d.name || d.title || d.category }],
  ["DELETE", "/rate-cards/:id", "Delete rate", { model: "rateCard", filter: byId(), name: (d) => d.name || d.title || d.category }],
  ["PATCH", "/transaction/:id/description", "Account entry", { model: "transaction", filter: byId("Transaction_uuid"), name: (t) => `No. ${t.Transaction_id || ""} ${t.Description}`, from: { description: "Description", Description: "Description" } }],
  ["PUT", "/transaction/:id", "Account entry", { model: "transaction", filter: byId("Transaction_uuid"), name: (t) => `No. ${t.Transaction_id || ""} ${t.Description}` }],
  ["DELETE", "/transaction/:id", "Delete account entry", { model: "transaction", filter: byId("Transaction_uuid"), name: (t) => `No. ${t.Transaction_id || ""} ${t.Description}, ₹${t.Total_Debit}` }],
  ["DELETE", "/accounts/opening-balance/:id", "Delete opening balance", card],
  ["DELETE", "/accounts/:id", "Delete account", card],
  ["PUT", "/ledger-groups/ledger-mapping", "Match older ledgers to ledger groups", card],
  ["PATCH", "/ledger-groups/ledgers/:id", "Ledger group of a ledger", card],
  ["PATCH", "/ledger-groups/:id/status", "Ledger group on or off", { model: "ledgerGroup", filter: byId("group_uuid"), name: (d) => d.group_name }],
  ["PUT", "/ledger-groups/:id", "Ledger group", { model: "ledgerGroup", filter: byId("group_uuid"), name: (d) => d.group_name }],
  ["DELETE", "/ledger-groups/:id", "Delete ledger group", { model: "ledgerGroup", filter: byId("group_uuid"), name: (d) => d.group_name }],
  ["PUT", "/payment_mode/update/:id", "Payment mode", card],
  ["DELETE", "/payment_mode/DeletePayment/:id", "Delete payment mode", card],
  ["PUT", "/vendors/masters/:id", "Vendor", { model: "vendorMaster", filter: byId("Vendor_uuid"), name: (d) => d.Vendor_name }],
  ["PUT", "/purchaseorder/:id", "Purchase", card],
  ["PATCH", "/paymentfollowup/:id", "Payment follow-up", card],
  ["DELETE", "/paymentfollowup/:id", "Delete payment follow-up", card],
  ["DELETE", "/diary/:id", "Delete diary page", card],
  ["DELETE", "/bank-statement/:id", "Delete bank statement", card],
  ["PUT", "/business-profile", "Business profile", card],
  ["DELETE", "/vendors/masters/:id", "Delete vendor", { model: "vendorMaster", filter: byId("Vendor_uuid"), name: (d) => d.Vendor_name }],
  ...approvalRules(byId),
  ["PUT", "/usergroup/updateUsergroupPermissions/:id", "Rights of a user group", card],
  ["PUT", "/users/updateUserPermissions/:id", "User rights", { model: "users", filter: byId("User_uuid"), name: (d) => d.User_name }],
  ["PUT", "/users/updateUser/:id", "User", { model: "users", filter: byId("User_uuid"), name: (d) => d.User_name }],
  ["PUT", "/users/update/:id", "User", { model: "users", filter: byId("User_uuid"), name: (d) => d.User_name }],
  ["PATCH", "/users/link-account/:id", "User account", { model: "users", filter: byId("User_uuid"), name: (d) => d.User_name }],
  ["DELETE", "/users/DeleteUser/:id", "Delete user", { model: "users", filter: byId("User_uuid"), name: (d) => d.User_name }],
].map(([method, path, what, rule]) => ({ method, what, ...rule, re: new RegExp(`^${path.replace(/:\w+/g, "([^/]+)")}/?$`, "i") }));

/** The edit rule a request falls under, or null for normal work. */
function ruleFor(method, path) {
  for (const rule of RULES) {
    if (rule.method !== method) continue;
    const match = rule.re.exec(path);
    if (!match) continue;
    let id = match[1] || "";
    try { id = decodeURIComponent(id); } catch { /* used as typed */ }
    return { rule, id };
  }
  return null;
}

const settings = async () => ({ on: true, superAdmins: [], ...(await AppSetting.getSetting(SETTING, {})) });

const alwaysSuper = (group) => ["owner", "super admin", "superadmin"].includes(roleOf(group));

/** Ids of the super admins that still are admins. Empty: nobody chosen yet. */
async function superAdminIds(saved) {
  const { superAdmins } = saved || await settings();
  const admins = await Users.find({}).select("User_group").lean();
  return admins.filter((u) => tierFor(u.User_group) >= 4 && (alwaysSuper(u.User_group) || superAdmins.includes(String(u._id)))).map((u) => String(u._id));
}

/** staff | admin | super */
async function levelOf(user, saved) {
  if (tierFor(user?.userGroup) < 4) return "staff";
  const ids = await superAdminIds(saved);
  return !ids.length || ids.includes(String(user.id)) ? "super" : "admin";
}

const HIDDEN = /password|token|secret|_uuid$|^_|^id$|expectedRevision|revision|^googleDrive$|^drive|folderId|templateFile|sourceFile/i;
const HIDDEN_IN = /_uuid$|^_|^id$|uuid$|^lineId$|^itemType$|^Priority$/i;

/** A value as the super admin can read it. */
function plain(value) {
  if (value == null || value === "") return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "string") return (/^\d{4}-\d\d-\d\dT/.test(value) ? value.slice(0, 10) : value).slice(0, 300);
  if (typeof value !== "object") return String(value);
  if (Array.isArray(value)) return value.map(plain).filter(Boolean).join("; ").slice(0, 600);
  if (value._bsontype) return String(value);
  return Object.entries(value).filter(([k, v]) => !HIDDEN_IN.test(k) && v !== "" && v != null && v !== false && typeof v !== "function")
    .map(([k, v]) => `${k.replace(/_/g, " ")}: ${plain(v)}`).filter((s) => !s.endsWith(": ")).join(", ").slice(0, 300);
}

function changesOf(rule, doc, body) {
  return Object.entries(body || {}).filter(([field]) => !HIDDEN.test(field)).map(([field, value]) => {
    const old = doc?.[rule.from?.[field] || field];
    return { field: rule.labels?.[field] || field.replace(/_/g, " "), from: plain(old), to: plain(value), known: Boolean(doc) && (rule.from ? field in rule.from : field in doc) };
  }).filter((c) => c.from !== c.to && (c.known || c.to)).slice(0, 40);
}

// Fields that hold the id of a ledger group -> where the record keeps it. The super admin reads the group's name.
const GROUP_FIELDS = { parent_group_id: "parent_group_uuid", ledger_group_id: "Ledger_group_uuid", Ledger_group_uuid: "Ledger_group_uuid" };
async function groupChanges(doc, body) {
  const fields = Object.keys(GROUP_FIELDS).filter((f) => typeof body?.[f] === "string");
  if (!fields.length) return [];
  const name = async (id) => (id ? (await m("ledgerGroup").findOne({ group_uuid: id }).select("group_name").lean())?.group_name || "" : "");
  const rows = [];
  for (const f of fields) rows.push({ field: "Under group", from: plain(await name(String(doc?.[GROUP_FIELDS[f]] || ""))), to: plain(await name(body[f])), known: true });
  return rows.filter((c) => c.from !== c.to);
}
const withoutNamed = (rule, body) => Object.fromEntries(Object.entries(body || {}).filter(([f]) => !(f in GROUP_FIELDS) && !(f in (rule.people || {}))));

/** People are sent as ids; the super admin reads their names. */
async function peopleChanges(rule, doc, body) {
  const rows = [];
  for (const [field, { label, path }] of Object.entries(rule.people || {})) {
    if (!Array.isArray(body?.[field])) continue;
    const names = async (filter) => (await Users.find(filter).select("User_name").sort({ User_name: 1 }).lean()).map((u) => u.User_name).join(", ") || "Nobody";
    rows.push({ field: label, from: await names({ [path]: rule.name(doc || {}) || null }), to: await names({ User_uuid: { $in: body[field].map(String) } }), known: true });
  }
  return rows.filter((c) => c.from !== c.to);
}

/** Decides one request: null = go on; otherwise what to answer. */
async function checkEdit({ method, path, url, body, isJson = true, user, group = "" }) {
  const found = ruleFor(method, path);
  if (!found) return null;
  const saved = await settings();
  if (!saved.on) return null;
  const { rule, id } = found;
  const doc = rule.model ? await m(rule.model).findOne(rule.filter(id) || { _id: null }).lean() : null;
  if (rule.when && !rule.when(doc)) return null;
  const level = await levelOf(user, saved);
  if (level === "super") return null;
  if (level === "staff") return { status: 403, message: "Only an admin can edit or delete this. Please ask an admin." };
  if (body?.Password) return { status: 403, message: "Only the super admin can change a password." };
  if (!isJson) return { status: 400, message: "An edit with a file cannot wait for approval. Send it without the file, or ask the super admin." };
  const request = await ChangeRequest.create({
    method, url, body: body && Object.keys(body).length ? body : null, group: String(group || "").slice(0, 60),
    what: rule.what, name: String((doc && rule.name?.(doc)) || "").trim().slice(0, 200), changes: [...await groupChanges(doc, body), ...await peopleChanges(rule, doc, body), ...changesOf(rule, doc, withoutNamed(rule, body))], askedBy: user.userName, askedById: user.id,
  });
  return { status: 202, pendingApproval: true, requestId: String(request._id), message: "Sent to the super admin. It changes after they approve it." };
}

async function requireSuper(user) {
  if (await levelOf(user) !== "super") throw refuse(403, "Only the super admin can do this.");
}

async function listRequests(user, { status = "pending" } = {}) {
  const level = await levelOf(user);
  if (level === "staff") throw refuse(403, "Only admins can see this.");
  const filter = { ...(level === "super" ? {} : { askedById: user.id }), status: status === "pending" ? { $in: ["pending", "applying"] } : { $nin: ["pending", "applying"] } };
  return ChangeRequest.find(filter).select("-body -url").sort({ createdAt: status === "pending" ? 1 : -1 }).limit(200).lean();
}

/** How many wait: for the super admin's badge and dashboard. */
async function waitingFor(user) {
  const level = await levelOf(user);
  return level === "staff" ? 0 : ChangeRequest.countDocuments({ status: "pending", ...(level === "super" ? {} : { askedById: user.id }) });
}

/**
 * Approve: sends the kept request again as the super admin.
 * send: ({ method, url, body }) => { ok, message }
 */
async function approve(id, user, send) {
  await requireSuper(user);
  const first = mongoose.isValidObjectId(id) && await ChangeRequest.findById(id).lean();
  if (!first) throw refuse(404, "This change was not found.");
  if (first.status !== "pending") throw refuse(409, "This change was already decided.");
  const all = first.group ? await ChangeRequest.find({ group: first.group, askedById: first.askedById, status: "pending" }).sort({ createdAt: 1 }).lean() : [first];
  for (const [i, change] of all.entries()) {
    // Claimed first, so two taps cannot apply it twice.
    const claimed = await ChangeRequest.updateOne({ _id: change._id, status: "pending" }, { $set: { status: "applying" } });
    if (!claimed.modifiedCount) throw refuse(409, "This change was already decided.");
    let result;
    try { result = await send({ method: change.method, url: change.url, body: change.body }); } catch { result = { ok: false, message: "MIS could not apply it. Please try again." }; }
    const done = { decidedBy: user.userName, decidedAt: new Date() };
    if (!result.ok) {
      await ChangeRequest.updateOne({ _id: change._id }, { $set: { ...done, status: "failed", note: String(result.message || "").slice(0, 300) } });
      if (i) await ChangeRequest.updateMany({ _id: { $in: all.slice(i + 1).map((c) => c._id) } }, { $set: { note: "The first part of this change was applied." } });
      throw refuse(409, `It could not be applied: ${result.message || "unknown reason"}`);
    }
    await ChangeRequest.updateOne({ _id: change._id }, { $set: { ...done, status: "approved" } });
  }
  return { applied: all.length };
}

async function reject(id, user, note = "") {
  await requireSuper(user);
  const first = mongoose.isValidObjectId(id) && await ChangeRequest.findById(id).lean();
  if (!first) throw refuse(404, "This change was not found.");
  const filter = first.group ? { group: first.group, askedById: first.askedById, status: "pending" } : { _id: first._id, status: "pending" };
  const { modifiedCount } = await ChangeRequest.updateMany(filter, { $set: { status: "rejected", decidedBy: user.userName, decidedAt: new Date(), note: String(note || "").trim().slice(0, 300) } });
  if (!modifiedCount) throw refuse(409, "This change was already decided.");
}

async function readSettings(user) {
  const saved = await settings(), ids = await superAdminIds(saved), level = await levelOf(user, saved);
  const admins = level === "staff" ? [] : (await Users.find({}).select("User_name User_group").lean()).filter((u) => tierFor(u.User_group) >= 4)
    .map((u) => ({ id: String(u._id), name: u.User_name, super: ids.includes(String(u._id)), fixed: alwaysSuper(u.User_group) }));
  return { on: saved.on, level, chosen: ids.length > 0, admins };
}

async function saveSettings(user, { on, superAdmins } = {}) {
  await requireSuper(user);
  const saved = await settings();
  const next = { on: typeof on === "boolean" ? on : saved.on, superAdmins: saved.superAdmins };
  if (Array.isArray(superAdmins)) {
    const admins = (await Users.find({}).select("User_group").lean()).filter((u) => tierFor(u.User_group) >= 4);
    next.superAdmins = admins.map((u) => String(u._id)).filter((id) => superAdmins.includes(id));
    if (!next.superAdmins.length && !admins.some((u) => alwaysSuper(u.User_group))) throw refuse(400, "Keep at least one super admin.");
  }
  await AppSetting.upsertSetting({ key: SETTING, value: next, description: "Who approves edits (Approvals screen)" });
  return readSettings(user);
}

module.exports = { ruleFor, checkEdit, levelOf, listRequests, waitingFor, approve, reject, readSettings, saveSettings };
