import { describe, expect, it } from 'vitest';

import { PRIMARY_NAV, SIDEBAR_GROUPS, itemsForSection } from './sidebarMenu';
import { ROUTES } from './routes';

/**
 * Where a menu entry lives decides whether anyone ever finds it.
 *
 * The sidebar is the application's only menu. Each heading in
 * `PRIMARY_NAV` lists its pages, so a page missing there can only be reached
 * by typing its URL.
 */

const SECTIONS = PRIMARY_NAV.map((def) => def.section);
const allItems = SIDEBAR_GROUPS.flatMap((group) => group.items);

describe('the sidebar', () => {
  it('has a unique section per heading', () => {
    expect(new Set(SECTIONS).size).toBe(SECTIONS.length);
  });

  it('gives every dropdown heading something to open', () => {
    for (const def of PRIMARY_NAV.filter((d) => !d.directPath)) {
      expect(itemsForSection(def.section).length, def.label).toBeGreaterThan(0);
    }
  });
});

describe('every menu item', () => {
  it('is under a sidebar heading', () => {
    const listed = PRIMARY_NAV.flatMap((def) => def.pages);
    expect(allItems.filter((item) => !listed.includes(item.path)).map((item) => item.label)).toEqual([]);
  });

  it('has a path and a label', () => {
    for (const group of SIDEBAR_GROUPS) {
      for (const item of group.items) {
        expect(item.label, `${group.label} item`).toBeTruthy();
        expect(item.path, `${group.label} → ${item.label}`).toBeTruthy();
      }
    }
  });
});

describe('Business Reports', () => {
  it('sits under the Reports heading', () => {
    const paths = itemsForSection('reports').map((item) => item.path);
    expect(paths).toContain(ROUTES.REPORTS_BUSINESS);
  });

  it('appears exactly once in the whole menu', () => {
    expect(allItems.filter((item) => item.path === ROUTES.REPORTS_BUSINESS)).toHaveLength(1);
  });

  it('is restricted to Admin and Owner', () => {
    const entry = allItems.find((item) => item.path === ROUTES.REPORTS_BUSINESS);
    expect(entry.roles).toEqual(['Admin', 'Owner']);
    expect(entry.roles).not.toContain('all');
  });
});

describe('one entry per page', () => {
  const paths = allItems.map((item) => item.path);

  it('leaves the home tabs to the Home heading', () => {
    for (const path of ['/attendance', '/tasks/my', '/allOrdersList', '/reports/outstanding', '/rate-calculator', '/accounts/followups']) {
      expect(paths).not.toContain(path);
    }
  });

  it('leaves add forms to their report, and lists to Master Lists', () => {
    for (const path of [ROUTES.ADD_CUSTOMER, ROUTES.ADD_ITEM, ROUTES.ADD_USER]) expect(paths).not.toContain(path);
    // Pending Reasons has its own entry, as the office asked.
    expect(paths.filter((path) => path.startsWith(ROUTES.MASTER_LISTS)).sort()).toEqual([ROUTES.MASTER_LISTS, ROUTES.PENDING_REASONS]);
    expect(paths).toEqual(expect.arrayContaining([ROUTES.REPORTS_CUSTOMERS, ROUTES.REPORTS_ITEMS, ROUTES.REPORTS_USERS]));
  });
});

describe('pages added to the menu', () => {
  it('lists the settings pages under Advance, in the agreed order', () => {
    expect(itemsForSection('advance').map((i) => i.label)).toEqual(['WhatsApp API', 'Gmail Accounts', 'Network Files', 'User Permissions', 'Excel Upload']);
  });

  it('has no separate website, order board, task, email or call log pages', () => {
    const paths = SIDEBAR_GROUPS.flatMap((g) => g.items).map((i) => i.path);
    for (const gone of ['/website-orders', '/website-designs', '/website-items', '/orders/board',
      '/tasks/pending', '/gmail/history', '/gmail/compose', '/calllogs']) {
      expect(paths).not.toContain(gone);
    }
  });

  it('does not gate Gmail Accounts on the gmail module it configures', () => {
    const entry = SIDEBAR_GROUPS.flatMap((g) => g.items).find((i) => i.path === ROUTES.GMAIL_ACCOUNTS);
    expect(entry.module).toBeUndefined();
  });
});
