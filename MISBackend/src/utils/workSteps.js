// The work an item goes through, as tick boxes on the order. Flex Banner:
// Design, Printing. Flex Banner with Fitting: Design, Printing, Frame, Fitting.
// A customer who brings a design needs only Printing, so staff untick Design.
//
// The list is kept on the item (Items.workSteps); what was ticked is kept on the
// order line (Items.steps, the names). Each ticked step becomes a job.

const { nameNow } = require("./listMeanings");

const COST_TYPES = ["none", "per_piece", "per_sqft", "per_running_ft", "flat"];
// The vendor group that usually does a step.
const GROUP_OF = { design: "Designing", designing: "Designing", printing: "Printing", lamination: "Lamination", cutting: "Cutting", binding: "Binding", packing: "Packing", frame: "Framing", framing: "Framing", fitting: "Installation", installation: "Installation" };
const MAX = 15;

const text = (v, max = 40) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const key = (v) => String(v ?? "").trim().toLowerCase();

/** The list as staff saved it on the item. Accepts names, or { name, … }. */
function cleanWorkSteps(list) {
  const seen = new Set(), out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const s = raw && typeof raw === "object" ? raw : { name: raw };
    const name = text(s.name);
    if (!name || seen.has(key(name)) || out.length >= MAX) continue;
    seen.add(key(name));
    const costType = COST_TYPES.includes(s.costType) ? s.costType : "none";
    const cost = Number(s.costAmount);
    out.push({
      name, vendorGroup: s.vendorGroup == null ? (GROUP_OF[key(name)] ? nameNow("vendor-services", GROUP_OF[key(name)]) : name) : text(s.vendorGroup, 60), vendorUuid: text(s.vendorUuid, 60),
      costType, costAmount: costType !== "none" && cost > 0 && cost < 10000000 ? Math.round(cost * 100) / 100 : 0,
      usual: s.usual !== false,
    });
  }
  return out;
}

/** Names ticked on an order line; undefined when the line says nothing about it. */
const cleanTicks = (list) => (Array.isArray(list) ? [...new Set(list.map((s) => text(s)).filter(Boolean))].slice(0, MAX) : undefined);

/** The steps to do for a line: the ticked ones, else the item's usual ones. */
function stepsOf(line, item) {
  const all = item?.workSteps || [];
  const ticked = cleanTicks(line?.steps);
  return ticked ? all.filter((s) => ticked.some((t) => key(t) === key(s.name))) : all.filter((s) => s.usual !== false);
}

/** Lines saved from a screen without tick boxes keep what was ticked before. */
function keepTicks(lines, previous = []) {
  const left = (previous || []).filter((p) => Array.isArray(p?.steps));
  return (lines || []).map((line) => {
    if (Array.isArray(line.steps)) return line;
    const at = left.findIndex((p) => key(p.Item) === key(line.Item));
    return at < 0 ? line : { ...line, steps: [...left.splice(at, 1)[0].steps] };
  });
}

module.exports = { GROUP_OF, cleanWorkSteps, cleanTicks, stepsOf, keepTicks };
