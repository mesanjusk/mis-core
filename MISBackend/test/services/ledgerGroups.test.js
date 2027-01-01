// The ledger group master: the standard groups, the rules of the hierarchy, and
// how ledgers and entries follow it.
require("../helpers/mongoSetup");
const { randomUUID } = require("crypto");
const { SYSTEM_GROUPS, EXTENDED_GROUPS, CODES } = require("../../src/constants/ledgerGroups");
const LedgerGroup = require("../../src/repositories/ledgerGroup");
const Audit = require("../../src/repositories/ledgerGroupAudit");
const seeds = require("../../src/services/ledgerGroupSeedService");
const groups = require("../../src/services/ledgerGroupService");
const ledgers = require("../../src/services/ledgerGroupLedgerService");
const registry = require("../../src/services/accountRegistry");
const lists = require("../../src/services/masterListsService");
const meanings = require("../../src/utils/listMeanings");
const { knownCompany, currentCompany } = require("../../src/services/companyContextService");
const { loadHierarchy } = require("../../src/services/ledgerGroupHierarchy");
const script = require("../../scripts/ledger-groups");
const m = (n) => require(`../../src/repositories/${n}`);

const actor = { userName: "Boss", id: "1" };
let company;
const id = async (code, of = company) => (await loadHierarchy(of)).code(code)?.group_uuid;
const add = async (group_name, parent, more = {}) => groups.create(company, { group_name, parent_group_id: /^\d+(-|$)/.test(parent) ? await id(parent) : parent, ...more }, actor);
const account = (Account_name, more = {}) => m("accounts").create({ Account_uuid: randomUUID(), Account_name, Account_type: "Expense", Account_code: Math.ceil(Math.random() * 1e6) + 9000, Normal_balance_side: "debit", ...more });
const party = (Customer_name, Customer_group, more = {}) => m("customer").create({ Customer_uuid: randomUUID(), Customer_name, Customer_group, Mobile_number: String(Math.random()), ...more });
const entry = (debit, credit, Amount, more = {}) => m("transaction").create({
  Transaction_uuid: randomUUID(), Transaction_id: Math.ceil(Math.random() * 1e9), Transaction_date: new Date("2026-05-01"), Description: "x", Payment_mode: "Journal", Created_by: "x", Total_Debit: Amount, Total_Credit: Amount,
  Journal_entry: [{ Account_id: debit, Type: "Debit", Amount }, { Account_id: credit, Type: "Credit", Amount }], ...more,
});

beforeEach(async () => {
  meanings.reset(); registry.invalidateCache();
  await seeds.prepareLedgerGroups();
  company = await knownCompany();
});

describe("the standard groups", () => {
  const TABLE = `
1000 | Capital Account | - | EQUITY | CREDIT | BALANCE_SHEET
1010 | Reserves & Surplus | 1000 | EQUITY | CREDIT | BALANCE_SHEET
2000 | Current Assets | - | ASSET | DEBIT | BALANCE_SHEET
2010 | Bank Accounts | 2000 | ASSET | DEBIT | BALANCE_SHEET
2020 | Cash-in-Hand | 2000 | ASSET | DEBIT | BALANCE_SHEET
2030 | Deposits (Asset) | 2000 | ASSET | DEBIT | BALANCE_SHEET
2040 | Loans & Advances (Asset) | 2000 | ASSET | DEBIT | BALANCE_SHEET
2050 | Stock-in-Hand | 2000 | ASSET | DEBIT | BALANCE_SHEET
2060 | Sundry Debtors | 2000 | ASSET | DEBIT | BALANCE_SHEET
3000 | Current Liabilities | - | LIABILITY | CREDIT | BALANCE_SHEET
3010 | Duties & Taxes | 3000 | LIABILITY | CREDIT | BALANCE_SHEET
3020 | Provisions | 3000 | LIABILITY | CREDIT | BALANCE_SHEET
3030 | Sundry Creditors | 3000 | LIABILITY | CREDIT | BALANCE_SHEET
4000 | Fixed Assets | - | ASSET | DEBIT | BALANCE_SHEET
5000 | Investments | - | ASSET | DEBIT | BALANCE_SHEET
6000 | Loans (Liability) | - | LIABILITY | CREDIT | BALANCE_SHEET
6010 | Bank OD A/c | 6000 | LIABILITY | CREDIT | BALANCE_SHEET
6020 | Secured Loans | 6000 | LIABILITY | CREDIT | BALANCE_SHEET
6030 | Unsecured Loans | 6000 | LIABILITY | CREDIT | BALANCE_SHEET
7000 | Branch/Divisions | - | ASSET | DEBIT | BALANCE_SHEET
8000 | Misc. Expenses (Asset) | - | ASSET | DEBIT | BALANCE_SHEET
9000 | Suspense A/c | - | ASSET | DEBIT | BALANCE_SHEET
10000 | Purchase Accounts | - | EXPENSE | DEBIT | PROFIT_AND_LOSS
11000 | Sales Accounts | - | INCOME | CREDIT | PROFIT_AND_LOSS
12000 | Direct Expenses | - | EXPENSE | DEBIT | PROFIT_AND_LOSS
13000 | Direct Incomes | - | INCOME | CREDIT | PROFIT_AND_LOSS
14000 | Indirect Expenses | - | EXPENSE | DEBIT | PROFIT_AND_LOSS
15000 | Indirect Incomes | - | INCOME | CREDIT | PROFIT_AND_LOSS`.trim().split("\n");

  test("are exactly 28: 15 primary and 13 under them, classified as agreed", async () => {
    const tree = await loadHierarchy(company);
    expect(tree.rows).toHaveLength(28);
    expect(tree.rows.filter((g) => g.parent_group_uuid === null)).toHaveLength(15);
    expect(tree.rows.filter((g) => g.parent_group_uuid)).toHaveLength(13);
    expect(tree.rows.every((g) => g.is_system_defined && g.is_active && g.company_uuid === company)).toBe(true);
    const got = tree.inOrder().map(({ row: g }) => [g.group_code, g.group_name, tree.get(g.parent_group_uuid)?.group_code || "-", g.account_nature, g.normal_balance, g.financial_statement].join(" | "));
    expect(got).toEqual(TABLE);
    expect(tree.rows.filter((g) => g.affects_gross_profit).map((g) => g.group_code).sort()).toEqual(["10000", "11000", "12000", "13000"]);
    expect(tree.code("6010").reporting_section).toBe("CURRENT_LIABILITIES");
  });

  test("adding them again, also at the same time, adds nothing", async () => {
    const before = await LedgerGroup.find({}).sort({ group_code: 1 }).lean();
    const reports = await Promise.all([seeds.initializeCompany(company), seeds.initializeCompany(company)]);
    expect(reports.map((r) => r.created)).toEqual([[], []]);
    expect(await LedgerGroup.find({}).sort({ group_code: 1 }).lean()).toEqual(before);
    const fresh = randomUUID();
    await Promise.all([1, 2, 3].map(() => seeds.initializeCompany(fresh)));
    expect(await LedgerGroup.countDocuments({ company_uuid: fresh })).toBe(28);
  });

  test("an older company gets what is missing; its own groups and changes stay", async () => {
    await groups.update(company, await id("2060"), { alias: "Customers" }, actor);
    await add("Local Schools", "2060");
    await LedgerGroup.deleteMany({ company_uuid: company, group_code: { $in: ["5000", "6000", "6010"] } });
    // Someone used the name for a group of their own.
    const taken = await add("Investments", "4000");
    const report = await seeds.initializeCompany(company);
    expect(report.created).toEqual(["6000", "6010"]);
    expect(report.conflicts).toEqual([expect.objectContaining({ group_code: "5000", existing_group_id: taken.id })]);
    expect(await groups.get(company, await id("2060"))).toMatchObject({ alias: "Customers", child_count: 1 });
    expect((await groups.get(company, taken.id)).is_system_defined).toBe(false);
  });

  test("the company is made once and is not a fixed id", async () => {
    await m("appSetting").AppSetting.deleteMany({});
    const ids = await Promise.all([currentCompany(), currentCompany(), currentCompany()]);
    expect(new Set(ids).size).toBe(1);
    expect(ids[0]).not.toBe(company);
  });
});

describe("the optional groups", () => {
  test("come under the right groups, with contra and Input GST classified apart, and only once", async () => {
    const report = await seeds.enableExtendedTemplate(company, { actor });
    expect(report.created).toHaveLength(EXTENDED_GROUPS.length);
    expect(new Set([...SYSTEM_GROUPS, ...EXTENDED_GROUPS].map((g) => g.code)).size).toBe(28 + EXTENDED_GROUPS.length);
    const tree = await loadHierarchy(company);
    expect(tree.path(tree.code("3010-GST-INPUT").group_uuid)).toBe("Current Liabilities > Duties & Taxes > GST Accounts > Input GST");
    expect(tree.code("3010-GST-INPUT")).toMatchObject({ account_nature: "ASSET", normal_balance: "DEBIT", reporting_section: "CURRENT_ASSETS", is_system_defined: false });
    expect(tree.code("3010-GST-OUTPUT")).toMatchObject({ account_nature: "LIABILITY", normal_balance: "CREDIT" });
    expect(tree.code("11000-RETURNS")).toMatchObject({ account_nature: "INCOME", normal_balance: "DEBIT", affects_gross_profit: true });
    expect(tree.code("10000-RETURNS")).toMatchObject({ account_nature: "EXPENSE", normal_balance: "CREDIT" });
    expect((await seeds.enableExtendedTemplate(company)).created).toEqual([]);
    expect(await LedgerGroup.countDocuments({ is_system_defined: true })).toBe(28);
  });

  test("keep groups staff made: the same one is used, another with its name is reported", async () => {
    const own = await add("gst  accounts", "3010");
    const other = await add("Depreciation", "12000");
    const report = await seeds.enableExtendedTemplate(company);
    expect(report.existing).toContain("3010-GST");
    expect(report.conflicts).toEqual([expect.objectContaining({ group_code: "14000-DEPN", existing_group_id: other.id })]);
    expect((await groups.children(company, own.id)).map((g) => g.group_name)).toEqual(["Input GST", "Output GST"]);
  });
});

describe("adding and changing groups", () => {
  test("a subgroup follows its parent and gets a code", async () => {
    const g = await add("  Local   Schools ", "2060", { alias: "Schools" });
    expect(g).toMatchObject({ group_name: "Local Schools", group_code: "2060-01", account_nature: "ASSET", normal_balance: "DEBIT", reporting_section: "CURRENT_ASSETS", affects_gross_profit: false, is_primary: false, is_system_defined: false, created_by: "Boss" });
    expect((await add("Colleges", "2060")).group_code).toBe("2060-02");
    expect((await add("Art", "12000")).affects_gross_profit).toBe(true);
    expect(await Audit.findOne({ group_uuid: g.id }).lean()).toMatchObject({ action: "create", actor: "Boss", before: null, after: { group_name: "Local Schools" } });
  });

  test("names and codes are not used twice", async () => {
    await add("Local Schools", "2060", { group_code: "SCH-1" });
    await expect(add(" local  SCHOOLS", "3030")).rejects.toMatchObject({ statusCode: 409 });
    await expect(add("sundry debtors", "3030")).rejects.toMatchObject({ statusCode: 409 });
    await expect(add("Other", "2060", { group_code: "sch-1" })).rejects.toMatchObject({ statusCode: 409 });
    await expect(add("Other", "2060", { group_code: "3010-GST" })).rejects.toMatchObject({ statusCode: 409 });
    await expect(add("  ", "2060")).rejects.toMatchObject({ statusCode: 400 });
    await expect(add("Other", "lg_missing")).rejects.toMatchObject({ statusCode: 400 });
    // The database refuses it too.
    const copy = (await LedgerGroup.findOne({ group_code: "SCH-1" }).lean());
    const { _id, ...rest } = copy;
    await expect(LedgerGroup.create({ ...rest, group_uuid: undefined, group_code: "SCH-2" })).rejects.toMatchObject({ code: 11000 });
    const results = await Promise.allSettled([1, 2, 3, 4].map(() => add("Same Moment", "2060")));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await Promise.all(["A1", "A2", "A3"].map((n) => add(n, "3030")));
    expect((await groups.children(company, await id("3030"))).map((g) => g.group_code)).toEqual(["3030-01", "3030-02", "3030-03"]);
  });

  test("groups can be nested very deep", async () => {
    let parent = await id("2060");
    for (let i = 1; i <= 40; i += 1) parent = (await add(`Level ${i}`, parent)).id;
    const tree = await loadHierarchy(company);
    expect(tree.ancestors(parent)).toHaveLength(41);
    expect(tree.root(parent).group_code).toBe("2000");
    expect(tree.isUnder(parent, CODES.SUNDRY_DEBTORS)).toBe(true);
    expect(await groups.descendantIds(company, await id("2060"))).toHaveLength(40);
    let node = (await groups.tree(company)).find((g) => g.group_code === "2000"), depth = 0;
    while (node.children.length) { node = node.children.at(-1); depth += 1; }
    expect(depth).toBe(41);
  });

  test("circles are not possible, also not by two moves at once", async () => {
    const a = await add("A1", "2060"), b = await add("B1", a.id), c = await add("C1", b.id), d = await add("D1", "2060");
    for (const to of [a.id, b.id, c.id]) await expect(groups.update(company, a.id, { parent_group_id: to }, actor)).rejects.toMatchObject({ statusCode: 400 });
    const both = await Promise.allSettled([groups.update(company, a.id, { parent_group_id: d.id }, actor), groups.update(company, d.id, { parent_group_id: a.id }, actor)]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const tree = await loadHierarchy(company);
    for (const g of [a, b, c, d]) expect(tree.root(g.id).group_code).toBe("2000");
  });

  test("a move brings the classification of the new parent to everything below", async () => {
    const a = await add("Site Costs", "12000"), b = await add("Fuel", a.id), c = await add("Fuel Refunds", b.id, { classification_mode: "CONTRA" });
    expect(c.normal_balance).toBe("CREDIT");
    const moved = await groups.update(company, a.id, { parent_group_id: await id("14000") }, actor);
    expect(moved).toMatchObject({ reporting_section: "INDIRECT_EXPENSE", affects_gross_profit: false, group_code: a.group_code });
    expect(await groups.get(company, c.id)).toMatchObject({ reporting_section: "INDIRECT_EXPENSE", affects_gross_profit: false, normal_balance: "CREDIT" });
    // With a ledger inside, it cannot become another kind of account.
    await lists.add("ledger-accounts", { name: "Diesel", Ledger_group_uuid: b.id });
    await expect(groups.update(company, a.id, { parent_group_id: await id("2000") }, actor)).rejects.toMatchObject({ statusCode: 409 });
    await groups.update(company, a.id, { parent_group_id: await id("12000") }, actor);
    expect(await groups.get(company, b.id)).toMatchObject({ reporting_section: "DIRECT_EXPENSE", affects_gross_profit: true, ledger_count: 1 });
  });

  test("exceptions are only the supported ones", async () => {
    await expect(add("X1", "2060", { account_nature: "INCOME" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(add("X1", "12000", { classification_mode: "RECLASSIFY", account_nature: "ASSET", reporting_section: "CURRENT_ASSETS" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(add("X1", "3010", { classification_mode: "RECLASSIFY", account_nature: "ASSET", reporting_section: "CURRENT_LIABILITIES" })).rejects.toMatchObject({ statusCode: 400 });
    expect(await add("Long Deposits", "2030", { classification_mode: "RECLASSIFY", account_nature: "ASSET", reporting_section: "NON_CURRENT_ASSETS" })).toMatchObject({ reporting_section: "NON_CURRENT_ASSETS", financial_statement: "BALANCE_SHEET" });
    expect(await add("Accumulated Depreciation", "4000", { classification_mode: "CONTRA" })).toMatchObject({ account_nature: "ASSET", normal_balance: "CREDIT" });
  });

  test("groups of MIS keep everything but alias and description", async () => {
    const debtors = await id("2060");
    expect(await groups.update(company, debtors, { alias: "Customers", description: "Who owes us", group_name: "Sundry Debtors" }, actor)).toMatchObject({ alias: "Customers" });
    for (const change of [{ group_name: "Customers" }, { parent_group_id: await id("3000") }, { classification_mode: "CONTRA" }]) await expect(groups.update(company, debtors, change, actor)).rejects.toMatchObject({ statusCode: 409 });
    await expect(groups.remove(company, debtors, actor)).rejects.toMatchObject({ statusCode: 409 });
    await expect(groups.setStatus(company, debtors, false, actor)).rejects.toMatchObject({ statusCode: 409 });
    expect((await groups.setStatus(company, await id("8000"), false, actor)).is_active).toBe(false);
  });

  test("a group in use is neither deleted nor switched off", async () => {
    const a = await add("Office Costs", "14000"), b = await add("Tea", a.id);
    await expect(groups.remove(company, a.id, actor)).rejects.toMatchObject({ statusCode: 409 });
    await expect(groups.setStatus(company, a.id, false, actor)).rejects.toMatchObject({ statusCode: 409 });
    const tea = await lists.add("ledger-accounts", { name: "Tea Stall", Ledger_group_uuid: b.id });
    await expect(groups.remove(company, b.id, actor)).rejects.toThrow("has 1 ledgers");
    await expect(groups.setStatus(company, b.id, false, actor)).rejects.toThrow("has 1 ledgers");
    await lists.remove("ledger-accounts", tea.id);
    await groups.setStatus(company, b.id, false, actor);
    await groups.setStatus(company, a.id, false, actor);
    await expect(groups.setStatus(company, b.id, true, actor)).rejects.toMatchObject({ statusCode: 409 });
    await expect(add("Milk", b.id)).rejects.toMatchObject({ statusCode: 409 });
    await expect(lists.add("ledger-accounts", { name: "Milk", Ledger_group_uuid: b.id })).rejects.toMatchObject({ statusCode: 409 });
    await groups.remove(company, b.id, actor);
    await groups.remove(company, a.id, actor);
    expect(await Audit.findOne({ group_uuid: a.id, action: "delete" }).lean()).toMatchObject({ before: { group_name: "Office Costs" }, after: null });
    // One a customer group points at stays too.
    const wedding = await add("Wedding Clients", "2060");
    await lists.add("customer-groups", { name: "Wedding", purpose: "none", Ledger_group_uuid: wedding.id });
    await expect(groups.remove(company, wedding.id, actor)).rejects.toThrow("customer group Wedding");
  });

  test("another company sees and changes nothing of it", async () => {
    const other = randomUUID();
    await seeds.initializeCompany(other);
    const mine = await add("Local Schools", "2060");
    for (const call of [() => groups.get(other, mine.id), () => groups.children(other, mine.id), () => groups.update(other, mine.id, { alias: "x" }, actor), () => groups.setStatus(other, mine.id, false, actor), () => groups.remove(other, mine.id, actor)]) {
      await expect(call()).rejects.toMatchObject({ statusCode: 404 });
    }
    await expect(groups.create(other, { group_name: "Y1", parent_group_id: mine.id }, actor)).rejects.toMatchObject({ statusCode: 400 });
    await expect(groups.update(company, mine.id, { parent_group_id: await id("2060", other) }, actor)).rejects.toMatchObject({ statusCode: 400 });
    expect((await groups.list(other, { search: "schools" })).rows).toEqual([]);
    // The same name and code are free there.
    expect((await groups.create(other, { group_name: "Local Schools", parent_group_id: await id("2060", other) }, actor)).group_code).toBe("2060-01");
  });
});

describe("reading", () => {
  test("search, filters, sorting and pages", async () => {
    await add("Local Schools", "2060", { alias: "Edu (local)" });
    const names = async (q) => (await groups.list(company, q)).rows.map((g) => g.group_name);
    expect(await names({ search: "edu (" })).toEqual(["Local Schools"]);
    expect(await names({ search: "2060" })).toEqual(["Sundry Debtors", "Local Schools"]);
    expect(await names({ search: "SUNDRY" })).toEqual(["Sundry Debtors", "Sundry Creditors"]);
    expect(await names({ parent_group_id: await id("1000") })).toEqual(["Reserves & Surplus"]);
    expect(await names({ account_nature: "INCOME" })).toEqual(["Sales Accounts", "Direct Incomes", "Indirect Incomes"]);
    expect(await names({ origin: "custom" })).toEqual(["Local Schools"]);
    expect((await groups.list(company, { group_type: "primary" })).pagination.total).toBe(15);
    expect((await groups.list(company, { financial_statement: "PROFIT_AND_LOSS" })).pagination.total).toBe(6);
    expect((await groups.list(company, { is_active: false })).rows).toEqual([]);
    const page = await groups.list(company, { page: 2, limit: 10, sort_by: "group_code", sort_order: "desc" });
    expect(page.pagination).toEqual({ page: 2, limit: 10, total: 29, pages: 3 });
    expect((await groups.list(company, { limit: 3, sort_order: "desc" })).rows.map((g) => g.group_code)).toEqual(["15000", "14000", "13000"]);
  });

  test("the dropdown has paths, and can be limited to one kind of ledger", async () => {
    const g = await add("Local Schools", "2060");
    const off = await add("Old Schools", "2060");
    await groups.setStatus(company, off.id, false, actor);
    expect(await groups.dropdown(company, { under: "2060" })).toEqual([expect.objectContaining({ group_code: "2060", depth: 1 }), expect.objectContaining({ id: g.id, path: "Current Assets > Sundry Debtors > Local Schools", parent_group_name: "Sundry Debtors", normal_balance: "DEBIT" })]);
    expect(await groups.dropdown(company)).toHaveLength(29);
    expect((await groups.tree(company)).find((x) => x.group_code === "2000").children.at(-1).children).toHaveLength(2);
    expect((await groups.tree(company, { activeOnly: true })).find((x) => x.group_code === "2000").children.at(-1).children).toHaveLength(1);
  });

  test("the number of queries does not grow with the groups", async () => {
    const mongoose = require("mongoose");
    // Indexes are made in the background after a model is first used; those are not queries of the tree.
    const count = async () => { let n = 0; mongoose.set("debug", (_collection, method) => { if (method !== "createIndex") n += 1; }); await groups.tree(company); mongoose.set("debug", false); return n; };
    await meanings.ensureFresh();
    const few = await count();
    for (let i = 0; i < 15; i += 1) await add(`Group ${i}`, "2060");
    expect(await count()).toBe(few);
  });
});

describe("ledgers", () => {
  test("a ledger takes its type and side from its group, and the side of its balance turns with it", async () => {
    await seeds.enableExtendedTemplate(company);
    const { id: returns } = await lists.add("ledger-accounts", { name: "Returned Goods", Ledger_group_uuid: await id("11000-RETURNS") });
    expect(await m("accounts").findOne({ Account_uuid: returns })).toMatchObject({ Account_type: "Income", Normal_balance_side: "debit" });
    await registry.updateBalance(returns, "Debit", 70);
    await lists.change("ledger-accounts", returns, { Ledger_group_uuid: await id("11000") });
    expect(await m("accounts").findOne({ Account_uuid: returns })).toMatchObject({ Normal_balance_side: "credit", Balance: -70 });
    await expect(lists.add("ledger-accounts", { name: "No group" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(lists.add("ledger-accounts", { name: "Wrong", Ledger_group_uuid: await id("11000"), Account_type: "Asset" })).rejects.toMatchObject({ statusCode: 400 });
    expect(await Audit.countDocuments({ action: "ledger" })).toBe(2);
    const field = (await lists.read("ledger-accounts")).fields[0];
    expect(field.options).toContainEqual([await id("11000-RETURNS"), "Sales Accounts > Sales Returns", "Income"]);
  });

  test("accounts MIS makes by itself get their group; it cannot be led away", async () => {
    for (const [name, code] of [["Cash", "2020"], ["UPI", "2010"], ["Sales", "11000"], ["Purchase", "10000"], ["Vendor Payable", "3030"], ["Opening Balance Equity", "1000"]]) {
      const { uuid } = await registry.resolve(name);
      expect((await m("accounts").findOne({ Account_uuid: uuid })).Ledger_group_uuid).toBe(await id(code));
    }
    const { uuid: odd } = await registry.resolve("Some New Name");
    expect((await m("accounts").findOne({ Account_uuid: odd })).Ledger_group_uuid).toBe("");
    const shop = await add("Shop Cash", "2020"), { uuid: cash } = await registry.resolve("Cash");
    await ledgers.assignLedger(company, cash, shop.id, actor);
    await expect(groups.update(company, shop.id, { parent_group_id: await id("2000") }, actor)).rejects.toThrow("MIS posts to Cash");
  });

  test("a ledger is known by the group it is under at any depth, whatever the group is called", async () => {
    const far = await add("Boards", (await add("Local Schools", "2060")).id);
    const kind = (ledger) => ledgers.ledgerCategory(company, ledger);
    const [asha, vendor, bank, school, odd] = [await party("Asha", "Customer"), await party("Colour Lab", "Account Payable"), await party("HDFC", "Bank and Account"), await party("DPS", "Schools"), await party("Odd", "Misc")];
    await lists.add("customer-groups", { name: "Schools", purpose: "none", Ledger_group_uuid: far.id });
    await ledgers.assignLedger(company, bank.Customer_uuid, await id("2010"), actor);
    expect(await Promise.all([asha, vendor, bank, school, odd].map((p) => kind(p.Customer_uuid)))).toEqual(["CUSTOMER", "SUPPLIER", "BANK", "CUSTOMER", null]);
    expect(await kind((await registry.resolve("Sales")).uuid)).toBe("SALES");
    expect((await ledgers.ledgerIdsUnder(company, await id("2060"))).sort()).toEqual([asha.Customer_uuid, school.Customer_uuid].sort());
    await groups.update(company, far.id, { group_name: "Renamed" }, actor);
    expect(await kind(school.Customer_uuid)).toBe("CUSTOMER");
    expect((await groups.get(company, await id("2060"))).ledger_count).toBe(1);
    await expect(ledgers.assignLedger(company, asha.Customer_uuid, await id("11000"), actor)).rejects.toMatchObject({ statusCode: 400 });
  });

  test("nothing can be posted to a group", async () => {
    const debtors = await id("2060"), { uuid: cash } = await registry.resolve("Cash");
    await expect(entry(debtors, cash, 10)).rejects.toThrow(/ledger UUID/);
  });

  test("balances add up through the groups, each entry once", async () => {
    const group = await add("Local Schools", "2060");
    await lists.add("customer-groups", { name: "Schools", purpose: "none", Ledger_group_uuid: group.id });
    const [school, asha, odd] = [await party("DPS", "Schools"), await party("Asha", "Customer"), await party("Odd", "Misc")];
    const sales = (await registry.resolve("Sales")).uuid, bank = (await registry.resolve("Bank")).uuid;
    // An old entry still names the account the party took over.
    const shadow = await account("DPS old", { Is_archived: true, Replaced_by_customer_uuid: school.Customer_uuid });
    await entry(school.Customer_uuid, sales, 100); await entry(shadow.Account_uuid, sales, 5); await entry(asha.Customer_uuid, sales, 50.1); await entry(odd.Customer_uuid, bank, 30);
    await entry(school.Customer_uuid, sales, 999, { Transaction_date: new Date("2025-01-01") });
    const out = await ledgers.groupBalances(company, { from: "2026-04-01", to: "2027-03-31" });
    const of = (code) => out.groups.find((g) => g.group_code === code);
    expect([of("2060-01").total.net, of("2060").own.net, of("2060").total.net, of("2000").total.net, of("11000").total.net]).toEqual([105, 50.1, 155.1, 125.1, -155.1]);
    expect(out.unassigned).toMatchObject({ net: 30, ledger_ids: [odd.Customer_uuid] });
    const primary = out.groups.filter((g) => !g.parent_group_id).reduce((n, g) => n + g.total.net, 0);
    expect(primary + out.unassigned.net).toBeCloseTo(0);
    // The overdrawn bank is shown as a current liability; its group stays an asset.
    expect(of("2010")).toMatchObject({ total: { net: -30 }, shown_as: { nature: "LIABILITY", section: "CURRENT_LIABILITIES" } });
    const suspense = await id("9000");
    expect((await groups.effectiveClassification(company, suspense, -5)).shown_as).toMatchObject({ nature: "LIABILITY", section: "SUSPENSE" });
    expect((await groups.effectiveClassification(company, suspense, 5)).shown_as.nature).toBe("ASSET");
    expect(await LedgerGroup.findOne({}).lean()).not.toHaveProperty("balance");
  });

  test("questions for reports", async () => {
    const g = await add("Local Schools", "2060");
    expect(await groups.ancestorIds(company, g.id)).toEqual([await id("2000"), await id("2060")]);
    expect((await groups.rootOf(company, g.id)).group_code).toBe("2000");
    expect(await groups.pathOf(company, g.id)).toBe("Current Assets > Sundry Debtors > Local Schools");
    expect([await groups.belongsToSystemGroup(company, g.id, "2060"), await groups.belongsToSystemGroup(company, g.id, "3030"), await groups.belongsToSystemGroup(company, g.id, g.group_code)]).toEqual([true, false, false]);
    expect((await groups.byStatement(company, "PROFIT_AND_LOSS")).map((r) => r.group_code)).toEqual(["10000", "11000", "12000", "13000", "14000", "15000"]);
  });
});

describe("older ledgers", () => {
  const old = (name, Account_group, Account_type, Normal_balance_side = "debit", more = {}) => account(name, { Account_group, Account_type, Normal_balance_side, ...more });

  test("are matched only when certain; nothing else about them changes", async () => {
    await old("Cash", "Cash & Bank", "Asset", "debit", { Balance: 40 });
    await old("Old Till", "Cash & Bank", "Asset");
    await old("Tea", "Operating Expenses", "Expense", "debit", { Balance: 12 });
    await old("Odd One", "Operating Expenses", "Asset");
    await old("Courier", "General", "Asset");
    await old("Binding", "direct  EXPENSES", "Expense");
    await old("Paper Mill", "Trade Payables", "Liability", "credit");
    // Staff had renamed the old group; it is still known.
    await lists.add("account-groups", { name: "Inventory" });
    await lists.change("account-groups", (await lists.read("account-groups")).rows[0].id, { name: "Godown" });
    await old("Paper Stock", "Godown", "Asset");
    await old("Gone", "General", "Asset", "debit", { Is_archived: true });
    await party("HDFC", "Bank and Account"); await party("Asha", "Customer");
    const before = await m("accounts").find({}).sort({ _id: 1 }).lean();
    const { summary, rows } = await ledgers.mappingPlan(company);
    expect(Object.fromEntries(rows.map((r) => [r.ledger_name, r.status]))).toEqual({
      Cash: "mapped", "Old Till": "ambiguous", Tea: "mapped", "Odd One": "conflict", Courier: "unmapped", Binding: "mapped", "Paper Mill": "mapped", "Paper Stock": "mapped", HDFC: "ambiguous",
    });
    expect(summary).toEqual({ mapped: 5, ambiguous: 2, conflict: 1, unmapped: 1 });
    expect(rows.find((r) => r.ledger_name === "Old Till").suggestions.map((s) => s.path)).toEqual(["Current Assets > Cash-in-Hand", "Current Assets > Bank Accounts"]);
    expect(await m("accounts").find({}).sort({ _id: 1 }).lean()).toEqual(before);

    expect(await ledgers.applyMapping(company, actor)).toEqual({ mapped: 5 });
    expect(await ledgers.applyMapping(company, actor)).toEqual({ mapped: 0 });
    const after = await m("accounts").find({}).sort({ _id: 1 }).lean();
    const rest = ({ Ledger_group_uuid: _g, updatedAt: _u, ...a }) => a;
    expect(after.map(rest)).toEqual(before.map(rest));
    expect(after.find((a) => a.Account_name === "Paper Stock").Ledger_group_uuid).toBe(await id("2050"));
    expect((await ledgers.mappingPlan(company)).rows).toHaveLength(4);
  });

  test("the script only looks unless told otherwise", async () => {
    await old("Tea", "Operating Expenses", "Expense");
    const lines = [];
    await LedgerGroup.deleteMany({}); await m("appSetting").AppSetting.deleteMany({});
    await script.run({ log: (l) => lines.push(l) });
    expect(await LedgerGroup.countDocuments()).toBe(0);
    expect(await m("appSetting").AppSetting.countDocuments()).toBe(0);
    expect(lines.join("\n")).toContain("missing: 28");
    expect(await script.run({ mode: "--seed", log: () => {} })).toMatchObject({ mapped: 1 });
    expect(await script.run({ mode: "--map", log: () => {} })).toMatchObject({ mapped: 0 });
    await script.run({ mode: "--extended", log: () => {} });
    expect(await LedgerGroup.countDocuments()).toBe(28 + EXTENDED_GROUPS.length);
  });
});
