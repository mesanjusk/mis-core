// Every list staff look after on the Master Lists screen: where it is kept,
// what can be set on it, and which records carry its name. A rename or a move
// follows these references, so nothing is left pointing at a name that is gone.

const ACCESS = [
  ["Owner", "Owner: everything, and approves changes"],
  ["Admin User", "Admin: everything"],
  ["Manager", "Manager: sees phone numbers and attendance"],
  ["Accounts", "Accounts: money pages"],
  ["Office User", "Office: orders and customers"],
  ["Designer", "Designer: gets the design work"],
  ["Post Print", "Post print: gets the finishing work"],
  ["Worker", "Worker: own work only"],
  ["Delivery", "Delivery: own work only"],
  ["Vendor", "Vendor: opens the vendor page"],
];
const PURPOSES = [
  ["none", "Nothing special"],
  ["regular", "New customers go here"],
  ["payable", "People we pay: vendors, freelancers"],
  ["bank", "Our cash, bank and UPI accounts"],
  ["office_vendor", "Office and vendor accounts (Record Expense)"],
];
const TYPES = ["Asset", "Liability", "Income", "Expense", "Equity"].map((t) => [t, t]);
const GROUP_TYPES = [["general", "General"], ["finished_goods", "Finished goods"], ["raw_materials", "Raw materials"], ["services", "Services"], ["consumables", "Consumables"], ["outsourced_work", "Outsourced work"]];
const ITEM_TYPES = [["finished_item", "Finished item"], ["raw_material", "Raw material"], ["service", "Service"], ["consumable", "Consumable"]];

const entry = (title, one, extra) => ({ title, one, model: "listEntry", idField: "_id", nameField: "name", entryList: true, fields: [], refs: [], ...extra });

// refs: { model, path, what }. `array`: a list of names. `inside`: the array the name sits in.
const LISTS = {
  "user-groups": {
    title: "User Groups", one: "user group", model: "usergroup", idField: "User_group_uuid", nameField: "User_group",
    help: "What the people of a group may do is set by its access, so you can call the group anything.",
    fields: [{ key: "accessAs", label: "Access", type: "select", options: ACCESS, required: true }],
    refs: [{ model: "users", path: "User_group", what: "users" }, { model: "items", path: "preferredUserGroups", array: true, what: "items" }],
  },
  "customer-groups": {
    title: "Customer Groups", one: "customer group", model: "customergroup", idField: "Customer_group_uuid", nameField: "Customer_group",
    help: "The use tells MIS which parties are our own bank accounts and which are people we pay.",
    fields: [
      { key: "purpose", label: "Used for", type: "select", options: PURPOSES, required: true },
      { key: "Ledger_group_uuid", label: "Ledger group", type: "ledgerGroup", statement: "BALANCE_SHEET", empty: "By its use" },
    ],
    refs: [{ model: "customer", path: "Customer_group", what: "customers" }],
  },
  "item-groups": {
    title: "Item Groups", one: "item group", model: "itemgroup", idField: "Item_group_uuid", nameField: "Item_group",
    help: "These are also the categories of sanjusk.in. A group inside another group is a sub group.",
    fields: [
      { key: "parentGroup_uuid", label: "Inside group", type: "parent" },
      { key: "groupType", label: "Kind", type: "select", options: GROUP_TYPES },
      { key: "defaultItemType", label: "New items are", type: "select", options: ITEM_TYPES },
      { key: "stockTrackedDefault", label: "Count stock for new items", type: "check" },
      { key: "description", label: "Description", type: "text" },
    ],
    refs: [
      { model: "items", path: "Item_group", what: "items" }, { model: "rateCard", path: "category", what: "rates" },
      { model: "itemOption", path: "groupNames", array: true, what: "add-ons" },
    ],
  },
  "task-groups": {
    title: "Task Groups", one: "task group", model: "taskgroup", idField: "Task_group_uuid", nameField: "Task_group",
    fields: [{ key: "Id", label: "Show as a step on the order", type: "check", on: 1, off: 0 }],
    refs: [{ model: "users", path: "Allowed_Task_Groups", array: true, what: "users" }],
  },
  "ledger-accounts": {
    title: "Ledger Accounts", one: "ledger account", model: "accounts", idField: "Account_uuid", nameField: "Account_name", byId: true,
    help: "Customers and vendors have their own ledger from their own page. These are the other accounts: rent, salary, sales, cash.",
    fields: [
      { key: "Ledger_group_uuid", label: "Under group", type: "ledgerGroup", required: true },
      // The group decides it. Only an older account without a group can still be given a type.
      { key: "Account_type", label: "Type", type: "select", options: TYPES, derivedFrom: "Ledger_group_uuid" },
      { key: "Alias", label: "Alias", type: "text" },
      { key: "Account_code", label: "Code", type: "number", help: "Leave empty for the next number." },
    ],
    refs: [{ model: "transaction", path: "Journal_entry.Account_id", inside: "Journal_entry", what: "entries" }, { model: "users", path: "AccountID", what: "users" }],
  },
  "account-groups": entry("Old Account Groups", "account group", { help: "From before Ledger Groups, which are used now. Kept to look up older accounts.", refs: [{ model: "accounts", path: "Account_group", what: "accounts" }] }),
  "payment-modes": {
    title: "Payment Modes", one: "payment mode", model: "payment_mode", idField: "Payment_mode_uuid", nameField: "Payment_name",
    help: "Entries already made keep the name they were saved with.", free: true,
    fields: [{ key: "postsTo", label: "Money goes to", type: "select", options: [["Cash", "Cash"], ["Bank", "Bank"], ["UPI", "UPI"]], required: true }],
    refs: [{ model: "transaction", path: "Payment_mode", what: "entries", keep: true }],
  },
  "vendor-services": entry("Vendor Services", "vendor service", {
    help: "The kinds of work a vendor does. An add-on or a job is offered to the vendors of its service.",
    refs: [
      { model: "vendorMaster", path: "Vendor_groups", array: true, what: "vendors" },
      { model: "itemOption", path: "choices.production.vendorGroup", inside: "choices", what: "add-ons" },
      { model: "items", path: "workSteps.vendorGroup", inside: "workSteps", what: "items" },
      { model: "order", path: "workRows.vendorGroup", inside: "workRows", what: "orders" },
    ],
  }),
  "item-work": entry("Work Steps", "work step", { help: "Offered as buttons when you set the work of an item. Items keep the steps they already have.", free: true }),
  "fixed-tasks": entry("Fixed Daily Tasks", "fixed task", {
    help: "Work that is done every day. Each person responsible sees it on their phone and marks it before ending the day.",
    // Kept on the users themselves, under this path.
    fields: [{ key: "people", label: "Who is responsible", type: "people", path: "Fixed_tasks" },
      { key: "dayBook", label: "Needs a photo of the Day Book page", type: "check", help: "On the phone this task opens the camera. The page is read and saved in the Day Book as a draft." }],
    refs: [{ model: "users", path: "Fixed_tasks", array: true, what: "users" }],
  }),
  "pending-reasons": entry("Pending Reasons", "reason", { help: "Staff choose one of these for each task they did not finish when they end the day.", free: true }),
  units: entry("Units", "unit", { refs: [{ model: "items", path: "unit", what: "items" }] }),
};

/** What the reasons start with. */
const PENDING_REASONS = ["Waiting for customer", "Waiting for material", "Waiting for vendor", "Machine problem", "Other urgent work", "Not enough time"];

// Lists with a full page of their own; shown on the same screen with their count.
const PAGES = [
  { key: "users", title: "Users", model: "users", path: "/reports/users" },
  { key: "customers", title: "Customers", model: "customer", path: "/reports/customers" },
  { key: "items", title: "Items", model: "items", path: "/reports/items" },
  { key: "vendors", title: "Vendors", model: "vendorMaster", path: "/vendors?tab=vendors" },
  { key: "ledger-groups", title: "Ledger Groups", model: "ledgerGroup", path: "/accounts/ledger-groups" },
];

/** An admin's change of a list waits for the super admin like any other edit. */
const approvalRules = (byId) => Object.entries(LISTS).flatMap(([kind, def]) => {
  const rule = {
    model: def.model, filter: def.idField === "_id" ? byId() : byId(def.idField), name: (d) => d[def.nameField],
    from: { name: def.nameField, ...Object.fromEntries(def.fields.map((f) => [f.key, f.key])) },
    people: Object.fromEntries(def.fields.filter((f) => f.type === "people").map((f) => [f.key, f])),
    labels: { name: "Name", ...Object.fromEntries(def.fields.map((f) => [f.key, f.label])) },
  };
  const what = def.one[0].toUpperCase() + def.one.slice(1);
  return [["PUT", `/masters/${kind}/:id`, what, rule], ["DELETE", `/masters/${kind}/:id`, `Delete ${def.one}`, rule]];
});

module.exports = { ACCESS, LISTS, PAGES, PENDING_REASONS, approvalRules };
