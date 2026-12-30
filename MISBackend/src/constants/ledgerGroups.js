// The chart of accounts: the groups every company starts with, and the words a
// group is described in. Code that needs "the customers" or "the banks" asks
// for a group by its code (CODES), never by its name or its database id.

const NATURES = ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"];
const BALANCES = ["DEBIT", "CREDIT"];
const STATEMENTS = ["BALANCE_SHEET", "PROFIT_AND_LOSS"];
const SECTIONS = [
  "CAPITAL_AND_RESERVES", "CURRENT_ASSETS", "NON_CURRENT_ASSETS", "CURRENT_LIABILITIES", "NON_CURRENT_LIABILITIES",
  "SALES", "PURCHASES", "DIRECT_INCOME", "DIRECT_EXPENSE", "INDIRECT_INCOME", "INDIRECT_EXPENSE", "BRANCH_AND_DIVISIONS", "SUSPENSE", "OTHER",
];

/**
 * How a group gets its accounting classification.
 *   INHERIT     everything from the group it is under
 *   CONTRA      the same, on the opposite side: Sales Returns, Drawings, Accumulated Depreciation
 *   RECLASSIFY  another side or section of the balance sheet: Input GST is an
 *               asset although it is kept under Duties & Taxes
 */
const MODES = ["INHERIT", "CONTRA", "RECLASSIFY"];
/** The sections a RECLASSIFY group may choose. */
const RECLASSIFY_SECTIONS = {
  ASSET: ["CURRENT_ASSETS", "NON_CURRENT_ASSETS", "OTHER"],
  LIABILITY: ["CURRENT_LIABILITIES", "NON_CURRENT_LIABILITIES", "OTHER"],
};

const NORMAL_BALANCE = { ASSET: "DEBIT", EXPENSE: "DEBIT", LIABILITY: "CREDIT", EQUITY: "CREDIT", INCOME: "CREDIT" };
/** Accounts.Account_type of a ledger under a group of this nature. */
const ACCOUNT_TYPE = { ASSET: "Asset", LIABILITY: "Liability", EQUITY: "Equity", INCOME: "Income", EXPENSE: "Expense" };

const CODES = Object.freeze({
  CAPITAL: "1000", RESERVES: "1010",
  CURRENT_ASSETS: "2000", BANK: "2010", CASH: "2020", DEPOSITS: "2030", LOANS_ADVANCES: "2040", STOCK: "2050", SUNDRY_DEBTORS: "2060",
  CURRENT_LIABILITIES: "3000", DUTIES_TAXES: "3010", PROVISIONS: "3020", SUNDRY_CREDITORS: "3030",
  FIXED_ASSETS: "4000", INVESTMENTS: "5000",
  LOANS: "6000", BANK_OD: "6010", SECURED_LOANS: "6020", UNSECURED_LOANS: "6030",
  BRANCH: "7000", MISC_EXPENSES: "8000", SUSPENSE: "9000",
  PURCHASE: "10000", SALES: "11000", DIRECT_EXPENSES: "12000", DIRECT_INCOMES: "13000", INDIRECT_EXPENSES: "14000", INDIRECT_INCOMES: "15000",
});

const group = (code, name, nature, section, more = {}) => ({
  code, name, parent: null, nature, section,
  statement: ["INCOME", "EXPENSE"].includes(nature) ? "PROFIT_AND_LOSS" : "BALANCE_SHEET",
  grossProfit: ["SALES", "PURCHASES", "DIRECT_INCOME", "DIRECT_EXPENSE"].includes(section),
  // Shown on the side its balance is on: an overdrawn bank is a liability.
  balanceBased: false,
  ...more,
});

/** The 28 groups of every company: 15 primary ones and 13 under them. */
const SYSTEM_GROUPS = Object.freeze([
  group("1000", "Capital Account", "EQUITY", "CAPITAL_AND_RESERVES"),
  group("1010", "Reserves & Surplus", "EQUITY", "CAPITAL_AND_RESERVES", { parent: "1000" }),
  group("2000", "Current Assets", "ASSET", "CURRENT_ASSETS"),
  group("2010", "Bank Accounts", "ASSET", "CURRENT_ASSETS", { parent: "2000", balanceBased: true }),
  group("2020", "Cash-in-Hand", "ASSET", "CURRENT_ASSETS", { parent: "2000" }),
  group("2030", "Deposits (Asset)", "ASSET", "CURRENT_ASSETS", { parent: "2000" }),
  group("2040", "Loans & Advances (Asset)", "ASSET", "CURRENT_ASSETS", { parent: "2000" }),
  group("2050", "Stock-in-Hand", "ASSET", "CURRENT_ASSETS", { parent: "2000" }),
  group("2060", "Sundry Debtors", "ASSET", "CURRENT_ASSETS", { parent: "2000" }),
  group("3000", "Current Liabilities", "LIABILITY", "CURRENT_LIABILITIES"),
  group("3010", "Duties & Taxes", "LIABILITY", "CURRENT_LIABILITIES", { parent: "3000" }),
  group("3020", "Provisions", "LIABILITY", "CURRENT_LIABILITIES", { parent: "3000" }),
  group("3030", "Sundry Creditors", "LIABILITY", "CURRENT_LIABILITIES", { parent: "3000" }),
  group("4000", "Fixed Assets", "ASSET", "NON_CURRENT_ASSETS"),
  group("5000", "Investments", "ASSET", "NON_CURRENT_ASSETS"),
  group("6000", "Loans (Liability)", "LIABILITY", "NON_CURRENT_LIABILITIES"),
  // Repayable on demand, so a current liability although it is under Loans.
  group("6010", "Bank OD A/c", "LIABILITY", "CURRENT_LIABILITIES", { parent: "6000" }),
  group("6020", "Secured Loans", "LIABILITY", "NON_CURRENT_LIABILITIES", { parent: "6000" }),
  group("6030", "Unsecured Loans", "LIABILITY", "NON_CURRENT_LIABILITIES", { parent: "6000" }),
  group("7000", "Branch/Divisions", "ASSET", "BRANCH_AND_DIVISIONS", { balanceBased: true }),
  group("8000", "Misc. Expenses (Asset)", "ASSET", "OTHER", { description: "Kept for older books. MIS never moves an expense here by itself." }),
  group("9000", "Suspense A/c", "ASSET", "SUSPENSE", { balanceBased: true }),
  group("10000", "Purchase Accounts", "EXPENSE", "PURCHASES"),
  group("11000", "Sales Accounts", "INCOME", "SALES"),
  group("12000", "Direct Expenses", "EXPENSE", "DIRECT_EXPENSE"),
  group("13000", "Direct Incomes", "INCOME", "DIRECT_INCOME"),
  group("14000", "Indirect Expenses", "EXPENSE", "INDIRECT_EXPENSE"),
  group("15000", "Indirect Incomes", "INCOME", "INDIRECT_INCOME"),
]);

const extra = (code, name, parent, more = {}) => ({ code, name, parent, mode: "INHERIT", ...more });

/** Optional groups a company can switch on. Parents come before their children. */
const EXTENDED_GROUPS = Object.freeze([
  extra("3010-GST", "GST Accounts", "3010"),
  extra("3010-GST-INPUT", "Input GST", "3010-GST", { mode: "RECLASSIFY", nature: "ASSET", section: "CURRENT_ASSETS" }),
  extra("3010-GST-OUTPUT", "Output GST", "3010-GST"),
  extra("3010-TDS", "TDS Accounts", "3010"),
  extra("3010-TCS", "TCS Accounts", "3010"),
  extra("2040-EMPLOYEE", "Employee Advances", "2040"),
  extra("2040-SUPPLIER", "Supplier Advances", "2040"),
  extra("3000-CUSTADV", "Customer Advances", "3000"),
  extra("3000-OUTEXP", "Outstanding Expenses", "3000"),
  extra("2000-PREPAID", "Prepaid Expenses", "2000"),
  extra("14000-BANK", "Bank Charges", "14000"),
  extra("14000-ADMIN", "Administrative Expenses", "14000"),
  extra("14000-SELLING", "Selling & Distribution Expenses", "14000"),
  extra("14000-FINANCE", "Financial Expenses", "14000"),
  extra("14000-STAFF", "Salary & Staff Expenses", "14000"),
  extra("14000-DEPN", "Depreciation", "14000"),
  extra("12000-MFG", "Manufacturing Expenses", "12000"),
  extra("4000-TANGIBLE", "Tangible Assets", "4000"),
  extra("4000-INTANGIBLE", "Intangible Assets", "4000"),
  extra("11000-DOMESTIC", "Domestic Sales", "11000"),
  extra("11000-EXPORT", "Export Sales", "11000"),
  extra("11000-RETURNS", "Sales Returns", "11000", { mode: "CONTRA" }),
  extra("10000-DOMESTIC", "Domestic Purchases", "10000"),
  extra("10000-IMPORT", "Import Purchases", "10000"),
  extra("10000-RETURNS", "Purchase Returns", "10000", { mode: "CONTRA" }),
]);

const RESERVED_CODES = new Set([...SYSTEM_GROUPS, ...EXTENDED_GROUPS].map((g) => g.code));

/** What a ledger is used as, by the system group it is under at any depth. */
const LEDGER_CATEGORIES = Object.freeze({
  CUSTOMER: CODES.SUNDRY_DEBTORS, SUPPLIER: CODES.SUNDRY_CREDITORS, BANK: CODES.BANK, BANK_OD: CODES.BANK_OD, CASH: CODES.CASH,
  TAX: CODES.DUTIES_TAXES, SALES: CODES.SALES, PURCHASE: CODES.PURCHASE,
});

/**
 * The older free-text account groups. One code: they mean the same. Several:
 * a person has to choose, so the ledger is reported and left alone.
 */
const LEGACY_GROUPS = Object.freeze({
  "cash & bank": [CODES.CASH, CODES.BANK],
  "trade receivables": [CODES.SUNDRY_DEBTORS],
  "trade payables": [CODES.SUNDRY_CREDITORS],
  "current liabilities": [CODES.CURRENT_LIABILITIES],
  revenue: [CODES.SALES, CODES.DIRECT_INCOMES, CODES.INDIRECT_INCOMES],
  advances: [CODES.LOANS_ADVANCES],
  "direct costs": [CODES.PURCHASE, CODES.DIRECT_EXPENSES],
  inventory: [CODES.STOCK],
  "operating expenses": [CODES.INDIRECT_EXPENSES],
  equity: [CODES.CAPITAL],
});

const nameKey = (value) => String(value ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

module.exports = {
  NATURES, BALANCES, STATEMENTS, SECTIONS, MODES, RECLASSIFY_SECTIONS, NORMAL_BALANCE, ACCOUNT_TYPE, CODES,
  SYSTEM_GROUPS, EXTENDED_GROUPS, RESERVED_CODES, LEDGER_CATEGORIES, LEGACY_GROUPS, nameKey,
};
