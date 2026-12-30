// What the Ledger Groups screen works out by itself. The server decides again.

export const LABELS = {
  ASSET: 'Asset', LIABILITY: 'Liability', EQUITY: 'Equity', INCOME: 'Income', EXPENSE: 'Expense',
  DEBIT: 'Debit', CREDIT: 'Credit', BALANCE_SHEET: 'Balance Sheet', PROFIT_AND_LOSS: 'Profit & Loss',
  CAPITAL_AND_RESERVES: 'Capital and Reserves', CURRENT_ASSETS: 'Current Assets', NON_CURRENT_ASSETS: 'Non-current Assets',
  CURRENT_LIABILITIES: 'Current Liabilities', NON_CURRENT_LIABILITIES: 'Non-current Liabilities', SALES: 'Sales', PURCHASES: 'Purchases',
  DIRECT_INCOME: 'Direct Income', DIRECT_EXPENSE: 'Direct Expense', INDIRECT_INCOME: 'Indirect Income', INDIRECT_EXPENSE: 'Indirect Expense',
  BRANCH_AND_DIVISIONS: 'Branch and Divisions', SUSPENSE: 'Suspense', OTHER: 'Other',
};
export const label = (value) => LABELS[value] || value || '';

export const MODES = [
  ['INHERIT', 'Same as the group above'],
  ['CONTRA', 'Opposite side (returns, drawings, accumulated depreciation)'],
  ['RECLASSIFY', 'Another place on the balance sheet'],
];
export const RECLASSIFY_SECTIONS = {
  ASSET: ['CURRENT_ASSETS', 'NON_CURRENT_ASSETS', 'OTHER'],
  LIABILITY: ['CURRENT_LIABILITIES', 'NON_CURRENT_LIABILITIES', 'OTHER'],
};
export const canReclassify = (parent) => Boolean(parent && RECLASSIFY_SECTIONS[parent.account_nature]);

/** What a group under this parent is, as the form shows it before saving. */
export function inherited(parent, { classification_mode: mode, account_nature: nature, reporting_section: section } = {}) {
  if (!parent) return null;
  const own = {
    account_nature: parent.account_nature, normal_balance: parent.normal_balance, financial_statement: parent.financial_statement,
    reporting_section: parent.reporting_section, affects_gross_profit: parent.affects_gross_profit,
  };
  if (mode === 'CONTRA') return { ...own, normal_balance: own.normal_balance === 'DEBIT' ? 'CREDIT' : 'DEBIT' };
  if (mode === 'RECLASSIFY') return { ...own, account_nature: nature, normal_balance: nature === 'LIABILITY' ? 'CREDIT' : 'DEBIT', reporting_section: section };
  return own;
}

/** Every group in tree order, with its depth. */
export function flatten(tree) {
  const out = [], stack = [...(tree || [])].reverse().map((node) => ({ node, depth: 0 }));
  while (stack.length) {
    const item = stack.pop();
    out.push({ ...item.node, depth: item.depth });
    stack.push(...[...(item.node.children || [])].reverse().map((node) => ({ node, depth: item.depth + 1 })));
  }
  return out;
}

/** The ids of a group and all groups below it: it cannot be moved into any of these. */
export function selfAndBelow(rows, id) {
  const ids = new Set([id]);
  for (const r of rows) if (ids.has(r.parent_group_id)) ids.add(r.id);
  return ids;
}

/**
 * The rows to show. A search keeps each match and the groups above it, so its
 * place stays visible, and opens the way to it.
 */
export function visibleRows(rows, open, search) {
  const text = search.trim().replace(/\s+/g, ' ').toLowerCase();
  const byId = new Map(rows.map((r) => [r.id, r]));
  if (text) {
    const keep = new Set(), matches = new Set();
    for (const r of rows) {
      if (![r.group_name, r.group_code, r.alias].some((v) => String(v || '').toLowerCase().includes(text))) continue;
      matches.add(r.id);
      for (let at = r; at && !keep.has(at.id); at = byId.get(at.parent_group_id)) keep.add(at.id);
    }
    return rows.filter((r) => keep.has(r.id)).map((r) => ({ ...r, match: matches.has(r.id) }));
  }
  const shown = new Set();
  return rows.filter((r) => {
    const show = !r.parent_group_id || (shown.has(r.parent_group_id) && open.has(r.parent_group_id));
    if (show) shown.add(r.id);
    return show;
  });
}

export const exportRows = (rows) => rows.map((r) => ({
  'Group Code': r.group_code, 'Group Name': r.group_name, Alias: r.alias, 'Parent Group': r.parent_group_name || '', 'Full Path': r.path,
  'Account Nature': label(r.account_nature), 'Normal Balance': label(r.normal_balance), 'Financial Statement': label(r.financial_statement), 'Reporting Section': label(r.reporting_section),
  'Affects Gross Profit': r.affects_gross_profit ? 'Yes' : 'No', 'Group Type': r.is_system_defined ? 'System' : 'Custom', Status: r.is_active ? 'Active' : 'Inactive',
  Subgroups: r.child_count, Ledgers: r.ledger_count, Description: r.description,
}));
