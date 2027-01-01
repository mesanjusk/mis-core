// Decides what every file in the folders is. Reads nothing and writes nothing:
// the same answer is shown before the sync starts and used when it runs.
const { readName, words, nameWords, sameWord, has, shared, WORK } = require("./names");

const isEnquiry = (o) => !(Number(o.Order_Number) > 0);

/** Files of one piece of work: the same number and name, or the same name without a number. */
function groupFiles(files) {
  const groups = [];
  for (const file of files) {
    const name = readName(file.name);
    if (name.blank) continue; // "1737.cdr", a blank waiting for a name
    const item = { ...file, ...name, label: file.name, words: nameWords(name.title) };
    const group = groups.find((g) => (item.known || g.known ? item.known === g.known : g.number === item.number && g.enquiry === item.enquiry
      && (g.key === item.key || (item.number > 0 && shared(item.words, g.words) > 0))));
    if (group) group.files.push(item);
    else groups.push({ number: item.number, enquiry: item.enquiry, key: item.key, known: item.known || "", words: item.words, files: [item] });
  }
  const rank = { final: 0, design: 1, print: 2 };
  for (const g of groups) g.files.sort((a, b) => rank[a.kind] - rank[b.kind]);
  return groups.sort((a, b) => (a.number || 1e9) - (b.number || 1e9));
}

/** The customer this name starts from; null when it is not certain. */
function findCustomer(title, customers) {
  const all = words(title), own = nameWords(title);
  const same = customers.filter((c) => words(c.Customer_name).join(" ") === all.join(" ") && all.length);
  if (same.length === 1) return same[0];
  const fits = customers.map((c) => ({ c, names: nameWords(c.Customer_name) }))
    .filter(({ names }) => names.length && names.every((w) => has(own, w)))
    // One word is enough only when nobody else is named in the file.
    .filter(({ names }) => names.length > 1 || own.length === 1);
  const most = Math.max(0, ...fits.map((f) => f.names.length));
  const best = fits.filter((f) => f.names.length === most);
  return best.length === 1 ? best[0].c : null;
}

const suggest = (own, customers) => customers.map((c) => ({ c, n: shared(nameWords(c.Customer_name), own) })).filter((s) => s.n).sort((a, b) => b.n - a.n).slice(0, 5)
  .map(({ c }) => ({ uuid: c.Customer_uuid, name: c.Customer_name }));

/** The name without the words for the work at its end: "Rahul Shah Wedding Card" is Rahul Shah. */
function personOf(title) {
  const parts = title.split(/\s+/);
  while (parts.length > 1 && WORK.has(parts[parts.length - 1].toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, ""))) parts.pop();
  return parts.join(" ").slice(0, 80);
}

/** What is left of the name after the customer's. */
function workOf(title, customerName) {
  const who = words(customerName), parts = title.split(/\s+/);
  let i = 0;
  const his = (part) => (words(part).length ? words(part).every((w) => who.some((n) => sameWord(n, w))) : !/[\p{L}\p{N}]/u.test(part));
  while (i < parts.length && his(parts[i])) i++;
  return parts.slice(i).join(" ");
}

/**
 * entries: open enquiries and orders without a file yet, and those already linked:
 *   { Order_uuid, Order_Number, Enquiry_Number, orderNote, customer, linked }
 * records: saved links and answers by Drive file id.
 */
function makePlan({ files, entries, customers, records }) {
  const byId = new Map(entries.map((e) => [e.Order_uuid, e]));
  const byKey = new Map();
  for (const r of records.values()) if (r.orderUuid && r.nameKey) byKey.set(r.nameKey, r.orderUuid);
  const free = new Map(entries.filter((e) => !e.linked && e.open).map((e) => [e.Order_uuid, { ...e, names: nameWords(e.customer), work: nameWords(e.orderNote).concat(words(e.orderNote).filter((w) => WORK.has(w) && !["design", "work"].includes(w))) }]));

  // The names its files had, for a new file with the number of something already linked.
  const wordsOf = new Map();
  for (const r of records.values()) if (r.orderUuid) wordsOf.set(r.orderUuid, [...(wordsOf.get(r.orderUuid) || []), ...nameWords(String(r.nameKey || "").split("|")[1])]);
  const linked = entries.filter((e) => e.linked);
  const knownOf = (file) => {
    const saved = records.get(file.id)?.orderUuid;
    if (saved) return saved;
    const name = readName(file.name), copied = byKey.get(name.key);
    if (copied && (name.number || byId.get(copied)?.open)) return copied;
    if (!name.number) return "";
    const own = nameWords(name.title);
    const his = linked.filter((e) => shared(own, [...nameWords(e.customer), ...(wordsOf.get(e.Order_uuid) || [])]) > 0);
    const order = name.enquiry ? null : his.find((e) => Number(e.Order_Number) === name.number);
    const enquiry = his.find((e) => Number(e.Enquiry_Number) === name.number);
    // Without the E it is an order's number. In 0 Today staff also number files themselves, so there it has to be the same name.
    const found = name.enquiry ? enquiry : order;
    if (!found) return "";
    const same = name.enquiry || file.area === "month" || own.every((w) => has(wordsOf.get(found.Order_uuid) || [], w));
    return same ? found.Order_uuid : "";
  };
  const groups = groupFiles(files.map((f) => ({ ...f, known: knownOf(f) })));
  const items = groups.map((g) => {
    const lead = g.files[0], all = words(lead.title);
    const confirmed = g.files.some((f) => f.area === "month");
    const answer = g.files.map((f) => records.get(f.id)?.choice).find((c) => c?.type) || null;
    const item = {
      id: lead.id, name: lead.label, title: lead.title, number: g.number, kind: confirmed ? "order" : "enquiry",
      prints: g.files.filter((f) => f.kind === "print" && f.area === "month"), files: g.files, action: "new", entry: null, customer: null, note: "", suggestions: [], entries: [], message: "",
    };
    const ask = (message, found = []) => Object.assign(item, {
      action: "ask", message, suggestions: suggest(lead.words, customers), person: personOf(lead.title),
      entries: found.map((e) => ({ uuid: e.Order_uuid, label: `${isEnquiry(e) ? `Enquiry E-${e.Enquiry_Number}` : `Order ${e.Order_Number}`} · ${[e.customer, e.orderNote].filter(Boolean).join(" · ")}` })),
    });
    const link = (entry) => { free.delete(entry.Order_uuid); return Object.assign(item, { action: g.known ? "known" : "link", entry, kind: confirmed || !isEnquiry(entry) ? "order" : "enquiry" }); };
    const create = (customer, newName = "") => {
      const name = customer?.Customer_name || newName;
      const size = lead.details && lead.kind !== "print" ? /^[\d.]+\s*[x×*]\s*[\d.]+/i.exec(lead.details)?.[0] || "" : "";
      return Object.assign(item, { customer: customer || { Customer_name: newName }, note: [workOf(lead.title, name), size].filter(Boolean).join(" ").slice(0, 300) || lead.title });
    };

    if (answer?.type === "skip") return Object.assign(item, { action: "skip", message: "Left out by the office." });
    if (g.known) {
      const entry = byId.get(g.known);
      if (!entry) return Object.assign(item, { action: "skip", message: "Its enquiry or order was deleted in MIS." });
      return link(entry);
    }
    if (answer?.type === "entry" && byId.has(answer.value)) return link(byId.get(answer.value));
    if (answer?.type === "customer") {
      const customer = customers.find((c) => c.Customer_uuid === answer.value);
      if (customer) return create(customer);
    }
    if (answer?.type === "newCustomer" && answer.value) {
      return create(customers.find((c) => words(c.Customer_name).join(" ") === words(answer.value).join(" ") && words(answer.value).length), answer.value);
    }

    const list = [...free.values()];
    const coversWork = (e) => e.work.every((w) => has(all, w));
    if (g.number) {
      const sameName = list.filter((e) => shared(e.names, lead.words) > 0);
      const asEnquiry = sameName.find((e) => isEnquiry(e) && e.Enquiry_Number === g.number);
      const asOrder = g.enquiry ? null : sameName.find((e) => !isEnquiry(e) && e.Order_Number === g.number);
      if (!confirmed && asEnquiry) return link(asEnquiry);
      if (confirmed && asOrder) return link(asOrder);
      if (confirmed && asEnquiry) return link(asEnquiry);
      if (asOrder && coversWork(asOrder)) return link(asOrder);
    }
    // No number of this MIS: the same customer and the same work.
    const found = list.filter((e) => e.names.length && e.names.every((w) => has(lead.words, w))).sort((a, b) => b.names.length - a.names.length);
    const closest = found.filter((e) => e.names.length === found[0].names.length);
    // Without words for its work, the full name has to be all there is in the file's name.
    const sure = closest.filter((e) => (e.work.length ? coversWork(e) : e.names.length > 1 && lead.words.length === all.length));
    if (sure.length === 1) return link(sure[0]);
    if (found.length) return ask("Is this one of these, or new work?", found.slice(0, 8));

    const customer = findCustomer(lead.title, customers);
    return customer ? create(customer) : ask("Whose work is this?");
  });
  return items;
}

module.exports = { makePlan, groupFiles, findCustomer, personOf, workOf };
