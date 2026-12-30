// Creates ledgers the way an accountant does: a name, and the group it is under.
//
// The group decides where the ledger is kept. Parties (Sundry Debtors, Sundry
// Creditors) and our own cash and bank accounts are rows of Customers, because
// orders, receipts and payments work with those. Every other ledger, such as
// rent, salary or furniture, is a row of Accounts.

const Customers = require("../repositories/customer");
const Customergroup = require("../repositories/customergroup");
const Accounts = require("../repositories/accounts");
const AppError = require("../utils/AppError");
const logger = require("../utils/logger");
const meanings = require("../utils/listMeanings");
const { CODES } = require("../constants/ledgerGroups");
const { knownCompany } = require("./companyContextService");
const { loadHierarchy, withHierarchyLock } = require("./ledgerGroupHierarchy");
const groups = require("./ledgerGroupLedgerService");
const registry = require("./accountRegistry");
const { postOpeningBalance } = require("./customerOpeningBalanceService");

// kind -> the groups it is under, and the use of the customer group it goes into.
const KINDS = {
  customer: { codes: [CODES.SUNDRY_DEBTORS], purpose: "regular" },
  supplier: { codes: [CODES.SUNDRY_CREDITORS], purpose: "payable" },
  cash: { codes: [CODES.CASH], purpose: "bank" },
  bank: { codes: [CODES.BANK, CODES.BANK_OD], purpose: "bank" },
};
const kindOf = (tree, groupUuid) => Object.keys(KINDS).find((k) => KINDS[k].codes.some((c) => tree.isUnder(groupUuid, c))) || "account";

const text = (value) => String(value ?? "").trim().replace(/\s+/g, " ");
const same = (name) => new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+")}\\s*$`, "i");

const CHECKS = {
  GSTIN: [/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, "The GSTIN has 15 letters and digits, such as 27ABCDE1234F1Z5."],
  PAN: [/^[A-Z]{5}\d{4}[A-Z]$/, "The PAN has 10 letters and digits, such as ABCDE1234F."],
  Pincode: [/^\d{6}$/, "The PIN code has 6 digits."],
  Ifsc: [/^[A-Z]{4}0[A-Z\d]{6}$/, "The IFSC has 11 letters and digits, such as HDFC0001234."],
};
const checked = (field, value) => {
  const v = text(value).replace(/\s/g, "").toUpperCase();
  if (v && !CHECKS[field][0].test(v)) throw new AppError(CHECKS[field][1], 400);
  return v;
};

/** The address, tax and bank fields that were sent, checked. */
function details(input) {
  const out = {};
  for (const f of ["Alias", "Address", "State"]) if (input[f] !== undefined) out[f] = text(input[f]).slice(0, 300);
  for (const f of ["GSTIN", "PAN", "Pincode"]) if (input[f] !== undefined) out[f] = checked(f, input[f]);
  if (out.GSTIN && out.PAN && out.GSTIN.slice(2, 12) !== out.PAN) throw new AppError("The PAN is not the one inside the GSTIN.", 400);
  if (input.Bank) {
    out.Bank = {
      Account_number: text(input.Bank.Account_number).replace(/\s/g, "").slice(0, 34), Ifsc: checked("Ifsc", input.Bank.Ifsc),
      Bank_name: text(input.Bank.Bank_name).slice(0, 100), Branch: text(input.Bank.Branch).slice(0, 100),
    };
  }
  return out;
}

/** What the form offers: the groups this user may use, and the customer groups. */
async function form({ mayAddAccounts }) {
  await meanings.ensureFresh();
  const tree = await loadHierarchy(await knownCompany());
  const chosen = await groups.chosenForParties();
  const rows = await Customergroup.find({}).select("Customer_group").sort({ Customer_group: 1 }).lean();
  const names = [...new Set(rows.map((r) => r.Customer_group).filter(Boolean))];
  return {
    may_add_accounts: mayAddAccounts,
    groups: tree.inOrder().filter(({ row }) => row.is_active).map(({ row, depth }) => ({
      id: row.group_uuid, group_name: row.group_name, group_code: row.group_code, path: tree.path(row.group_uuid), depth, kind: kindOf(tree, row.group_uuid),
      account_nature: row.account_nature, normal_balance: row.normal_balance, financial_statement: row.financial_statement, reporting_section: row.reporting_section, affects_gross_profit: row.affects_gross_profit,
    })).filter((g) => mayAddAccounts || g.kind !== "account"),
    categories: names.map((name) => ({ name, purpose: meanings.customerPurpose(name), ledger_group_id: groups.partyGroup(tree, { Customer_group: name }, chosen)?.group_uuid || "" })),
  };
}

/** What to save on a party so that it is in this group; empty when its customer group puts it there anyway. */
async function ownGroup(tree, groupUuid, customerGroup) {
  if (!groupUuid) return "";
  const group = groups.usableGroup(tree, groupUuid);
  if (group.financial_statement !== "BALANCE_SHEET") throw new AppError("A customer or party belongs in a balance sheet group.", 400);
  return groups.partyGroup(tree, { Customer_group: customerGroup }, await groups.chosenForParties()) === group ? "" : groupUuid;
}

async function checkPartyName(tree, name) {
  const party = await Customers.findOne({ Customer_name: same(name) }).select("Customer_name").lean();
  if (party) throw new AppError(`${party.Customer_name} is a ledger already.`, 409);
  // Accounts MIS once made for a party by its name do not stop the party itself.
  const account = groups.systemMeta(name) ? null : await Accounts.findOne({ Account_name: same(name), Is_archived: { $ne: true }, Ledger_group_uuid: { $nin: ["", null] } }).lean();
  if (account && kindOf(tree, account.Ledger_group_uuid) === "account") throw new AppError(`${account.Account_name} is a ledger already, under ${tree.path(account.Ledger_group_uuid)}.`, 409);
}

async function customerGroupFor(kind, wanted) {
  if (!wanted) return meanings.customerGroupName(KINDS[kind].purpose);
  const row = await Customergroup.findOne({ Customer_group: same(wanted) }).select("Customer_group").lean();
  if (!row) throw new AppError(`The customer group ${wanted} was not found.`, 400);
  if ((meanings.customerPurpose(row.Customer_group) === "bank") !== (KINDS[kind].purpose === "bank")) throw new AppError(`${row.Customer_group} does not fit this ledger group.`, 400);
  return row.Customer_group;
}

async function createParty(company, kind, name, input, actor) {
  const Customer_group = await customerGroupFor(kind, text(input.Customer_group));
  const isParty = kind === "customer" || kind === "supplier";
  const more = details(input);
  try {
    return await withHierarchyLock(company, async (tree) => {
      groups.usableGroup(tree, input.Ledger_group_uuid);
      await checkPartyName(tree, name);
      const [row] = await Customers.create([{
        ...more, Customer_name: name, Customer_group, Ledger_group_uuid: await ownGroup(tree, input.Ledger_group_uuid, Customer_group),
        // Left out when empty: two parties saved with "no number" would clash.
        Mobile_number: text(input.Mobile_number) || undefined, Email: text(input.Email), Tags: input.Tags || [],
        PartyRoles: isParty && input.PartyRoles?.length ? input.PartyRoles : [kind === "supplier" ? "vendor" : "customer"],
        Capabilities: kind === "supplier" ? input.Capabilities || [] : [],
      }]);
      await groups.recordLedgerMove(company, { ledger: row.Customer_uuid, from: "", to: input.Ledger_group_uuid }, actor);
      return row.Customer_uuid;
    });
  } catch (err) {
    if (err?.code === 11000 && err.keyPattern?.Mobile_number) throw new AppError("Another customer already has this mobile number", 409);
    throw err;
  }
}

/** Creates a ledger and posts its opening balance. */
async function create(input, actor, { mayAddAccounts }) {
  await meanings.ensureFresh();
  const company = await knownCompany();
  const tree = await loadHierarchy(company);
  groups.usableGroup(tree, input.Ledger_group_uuid);
  const kind = kindOf(tree, input.Ledger_group_uuid);
  const name = text(input.Ledger_name);
  if (name.length < 2) throw new AppError("The name needs at least 2 letters.", 400);

  let id;
  if (kind === "account") {
    if (!mayAddAccounts) throw new AppError("You can add customers, suppliers, cash and bank accounts. Ask an admin for other ledgers.", 403);
    ({ id } = await require("./masterListsService").add("ledger-accounts", { name, Ledger_group_uuid: input.Ledger_group_uuid, Alias: input.Alias }, actor));
  } else {
    id = await createParty(company, kind, name, input, actor);
    registry.invalidateCache();
  }

  const amount = Number(input.Opening_balance) || 0;
  const result = { id, name, kind, path: tree.path(input.Ledger_group_uuid), opening_balance_posted: false };
  if (amount > 0) {
    const side = input.Opening_balance_type || tree.get(input.Ledger_group_uuid).normal_balance.toLowerCase();
    const date = input.Opening_balance_date ? new Date(input.Opening_balance_date) : null;
    try {
      await postOpeningBalance({ ledgerUuid: id, ledgerName: name, amount, side, date, createdBy: actor?.userName, party: kind !== "account" });
      if (kind !== "account") await Customers.updateOne({ Customer_uuid: id }, { $set: { Opening_balance: amount, Opening_balance_type: side, Opening_balance_date: date } });
      result.opening_balance_posted = true;
    } catch (err) {
      // The ledger is there. The screen says that only the balance is missing.
      logger.error({ err, ledger: id }, "The opening balance of a new ledger could not be posted");
    }
  }
  return result;
}

/** For a list of parties: party -> { id, name, path } of its ledger group. */
async function partyGroupReader() {
  await meanings.ensureFresh();
  const tree = await loadHierarchy(await knownCompany());
  const chosen = await groups.chosenForParties();
  return (party) => {
    const group = groups.partyGroup(tree, party, chosen);
    return { id: group?.group_uuid || "", name: group?.group_name || "", path: group ? tree.path(group.group_uuid) : "" };
  };
}

module.exports = { KINDS, kindOf, form, create, details, ownGroup, partyGroupReader };
