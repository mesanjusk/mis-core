// What a group MEANS, apart from what it is called. Staff may rename "Admin User"
// or "Bank and Account" on the Master Lists screen; the rights and the accounting
// follow the meaning saved on the group. A group without a saved meaning keeps
// the one its name always had.
//
// Kept in memory because rights are checked on every request. It is read again
// after each change, and every minute in case another server made the change.

const mongoose = require("mongoose");

const key = (value) => String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const escape = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const MAX_AGE_MS = 60_000;

const CUSTOMER_PURPOSES = {
  regular: { name: "Customer", re: /^\s*customer\s*$/i },
  payable: { name: "Account Payable", re: /^\s*account\s*payable\s*$/i },
  bank: { name: "Bank and Account", re: /^\s*bank\s+and\s+account\s*$/i },
  office_vendor: { name: "Office & Vendor", re: /^\s*office\s*&\s*vendor\s*$/i },
};

const empty = () => ({ access: new Map(), purposes: new Map(), modes: new Map(), renamed: new Map(), at: 0 });
let state = empty();
let loading = null;

async function reload() {
  const [groups, customerGroups, modes, entries] = await Promise.all([
    require("../repositories/usergroup").find({}).select("User_group accessAs").lean(),
    require("../repositories/customergroup").find({}).select("Customer_group purpose").sort({ _id: 1 }).lean(),
    require("../repositories/payment_mode").find({}).select("Payment_name postsTo").lean(),
    require("../repositories/listEntry").find({ was: { $ne: "" } }).select("list name was").lean(),
  ]);
  const next = { ...empty(), at: Date.now() };
  for (const g of groups) if (g.accessAs) next.access.set(key(g.User_group), g.accessAs);
  for (const g of customerGroups) next.purposes.set(key(g.Customer_group), { name: g.Customer_group, purpose: g.purpose || "" });
  for (const m of modes) if (m.postsTo) next.modes.set(key(m.Payment_name), m.postsTo);
  for (const e of entries) next.renamed.set(`${e.list}|${key(e.was)}`, e.name);
  state = next;
}

/** Reads the lists when they were not read lately. Cheap to await on every request. */
async function ensureFresh() {
  if (Date.now() - state.at < MAX_AGE_MS || mongoose.connection.readyState !== 1) return;
  if (!loading) loading = reload().finally(() => { loading = null; });
  // A list that is only old is good enough while it is being read again.
  if (state.at) loading.catch(() => {});
  else await loading;
}

/** The role a user group works as: "Admin User" for a renamed admin group. */
const accessName = (group) => state.access.get(key(group)) || String(group ?? "");

/** For a query on Users: the groups that work as a role matching the pattern. */
function groupsWorkingAs(pattern) {
  const own = [...state.access].filter(([, role]) => pattern.test(role)).map(([name]) => new RegExp(`^\\s*${escape(name)}\\s*$`, "i"));
  const other = [...state.access].filter(([name, role]) => pattern.test(name) && !pattern.test(role)).map(([name]) => new RegExp(`^\\s*${escape(name)}\\s*$`, "i"));
  return { $in: [pattern, ...own], ...(other.length ? { $nin: other } : {}) };
}

function customerPurpose(group) {
  const saved = state.purposes.get(key(group))?.purpose;
  if (saved) return saved;
  return Object.keys(CUSTOMER_PURPOSES).find((p) => CUSTOMER_PURPOSES[p].re.test(String(group ?? ""))) || "";
}

/** For a query on Customers: every group with this purpose. */
function customerGroupsFor(purpose) {
  const { re } = CUSTOMER_PURPOSES[purpose];
  const rows = [...state.purposes.values()];
  const own = rows.filter((g) => g.purpose === purpose).map((g) => new RegExp(`^\\s*${escape(g.name)}\\s*$`, "i"));
  // The usual name counts too, unless staff gave that name another purpose.
  const other = rows.some((g) => re.test(g.name) && g.purpose && g.purpose !== purpose);
  return { $in: [...(other ? [] : [re]), ...own] };
}

/** The group a new record of this purpose goes into. */
const customerGroupName = (purpose) =>
  [...state.purposes.values()].find((g) => customerPurpose(g.name) === purpose)?.name || CUSTOMER_PURPOSES[purpose].name;

/** Cash, Bank or UPI for a payment mode staff mapped; empty when they did not. */
const paymentAccount = (mode) => state.modes.get(key(mode)) || "";

/** Today's name of a list entry the code knows by its first name. */
const nameNow = (list, was) => state.renamed.get(`${list}|${key(was)}`) || was;

/** For tests. */
const reset = () => { state = empty(); };

module.exports = {
  CUSTOMER_PURPOSES, key, reload, ensureFresh, accessName, groupsWorkingAs, customerPurpose, customerGroupsFor, customerGroupName, paymentAccount, nameNow, reset,
};
