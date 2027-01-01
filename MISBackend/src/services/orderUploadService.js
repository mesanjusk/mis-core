/**
 * Orders and enquiries from the Orders sheet of the upload file. Each becomes an
 * ordinary order or enquiry and keeps the number written in the file.
 */
const Customers = require("../repositories/customer");
const Orders = require("../repositories/order");
const meanings = require("../utils/listMeanings");
const logger = require("../utils/logger");
const { createOrder } = require("./orderCreateService");

const text = (value) => String(value ?? "").trim().replace(/\s+/g, " ");
const keyOf = (value) => text(value).toLowerCase();
const KINDS = { "": "order", order: "order", confirmed: "order", enquiry: "enquiry", inquiry: "enquiry" };
const FIELD = { order: "Order_Number", enquiry: "Enquiry_Number" };
const noteKey = (kind, customer, note) => [kind, customer, keyOf(note)].join("|");

async function readOrders(rows, mobileOf) {
  if (!rows.length) return [];
  const [customers, orders] = await Promise.all([
    Customers.find({}).select("Customer_uuid Customer_name Mobile_number").lean(),
    Orders.find({}).select("Order_Number Enquiry_Number Customer_uuid orderNote").lean(),
  ]);
  const byName = new Map(customers.map((c) => [keyOf(c.Customer_name), c]));
  const byMobile = new Map(customers.filter((c) => mobileOf(c.Mobile_number)).map((c) => [mobileOf(c.Mobile_number), c]));
  const taken = { order: new Map(), enquiry: new Map() }, notes = new Set(), inFile = new Set(), newNames = new Set();
  for (const o of orders) {
    const kind = o.Order_Number > 0 ? "order" : "enquiry";
    for (const k of ["order", "enquiry"]) if (o[FIELD[k]] > 0) taken[k].set(o[FIELD[k]], o);
    notes.add(noteKey(kind, o.Customer_uuid, o.orderNote));
  }

  return rows.map((row) => {
    const name = text(row.name);
    const as = (status, message = "") => ({ report: { row: Number(row.row) || 0, name, status, message } });
    if (!name) return as("error", "Customer name is empty.");
    const kind = KINDS[keyOf(row.type)];
    if (!kind) return as("error", "Type must be Order or Enquiry.");
    const number = text(row.number) ? Number(text(row.number)) : 0;
    if (!Number.isInteger(number) || number < 0 || number > 1e6) return as("error", "No. must be a whole number.");
    if (number && inFile.has(`${kind}${number}`)) return as("error", `${kind === "order" ? "Order" : "Enquiry"} ${number} is in the sheet twice.`);
    if (number) inFile.add(`${kind}${number}`);
    const mobiles = text(row.mobile).split(/[,;/]/).map(text).filter(Boolean).map(mobileOf);
    if (mobiles.includes(null)) return as("error", "Mobile number must have 10 digits. Put a comma between two numbers.");

    const customer = byName.get(keyOf(name)) || mobiles.map((m) => byMobile.get(m)).find(Boolean) || null;
    // A customer has one mobile number; a second one is kept on the order.
    const note = [text(row.details).slice(0, 500), mobiles.length > 1 ? `Other mobile: ${mobiles.slice(1).join(", ")}` : ""].filter(Boolean).join(" · ");
    const holder = number ? taken[kind].get(number) : null;
    if (customer && holder?.Customer_uuid === customer.Customer_uuid) return as("skip", "Already in the MIS.");
    if (holder) return as("error", `${kind === "order" ? "Order" : "Enquiry"} ${number} is already used for someone else. If that one is only a test, go live first. Otherwise leave No. empty to get the next number.`);
    if (customer && notes.has(noteKey(kind, customer.Customer_uuid, note))) return as("skip", "The same one is already in the MIS.");

    let message = "";
    if (!customer && !newNames.has(keyOf(name))) {
      const first = keyOf(name).split(/[\s,–-]/)[0];
      const like = first.length > 3 ? customers.filter((c) => keyOf(c.Customer_name).split(/[\s,–-]+/).includes(first)).slice(0, 4).map((c) => c.Customer_name) : [];
      message = `New customer.${like.length ? ` Similar in the MIS: ${like.join("; ")}. If it is one of these, write that name in the file.` : ""}`;
      newNames.add(keyOf(name));
    } else if (customer && keyOf(customer.Customer_name) !== keyOf(name)) message = `Goes to ${customer.Customer_name}, who has this mobile number.`;
    return { ...as("new", message), kind, number, name, mobile: mobiles[0] || "", note, customer };
  });
}

const sameName = (name) => new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+")}\\s*$`, "i");

async function saveOrder({ kind, number, name, mobile, note, customer }, { createdBy }) {
  const mobileFree = mobile && !await Customers.exists({ Mobile_number: mobile });
  let party = customer || await Customers.findOne({ Customer_name: sameName(name) }).lean();
  if (!party) {
    await meanings.ensureFresh();
    party = await Customers.create({ Customer_name: name, Customer_group: meanings.customerGroupName("regular"), ...(mobileFree ? { Mobile_number: mobile } : {}) });
  } else if (!party.Mobile_number && mobileFree) await Customers.updateOne({ _id: party._id }, { $set: { Mobile_number: mobile } });
  const { data } = await createOrder({ Customer_uuid: party.Customer_uuid, orderMode: "note", orderNote: note, isEnquiry: kind === "enquiry" }, { admin: true, user: createdBy, number });
  if (!data.success) throw new Error(data.message);
  if (data.warning) logger.warn({ order: data.orderNumber }, "Order upload: the design file was not made");
  return `${kind === "order" ? `Order ${data.orderNumber}` : `Enquiry ${data.enquiryNumber}`}${data.warning ? ", without its design file" : ""}`;
}

module.exports = { readOrders, saveOrder };
