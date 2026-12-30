import { describe, expect, test } from 'vitest';
import { currentPageTitle, filterMenu, shouldShowGlobalBack } from './TopNavbar';
import { findCurrentItem } from '../hooks/useNavMenu';
import { ROUTES } from '../constants/routes';

describe('TopNavbar global back navigation', () => {
  test('hides the back button on Home and Dashboard aliases', () => {
    expect(shouldShowGlobalBack(ROUTES.HOME)).toBe(false);
    expect(shouldShowGlobalBack(ROUTES.DASHBOARD)).toBe(false);
  });

  test('shows the back button on ledger and other authenticated screens', () => {
    expect(shouldShowGlobalBack(ROUTES.LEDGER)).toBe(true);
    expect(shouldShowGlobalBack('/accounts/bank-reconciliation/example')).toBe(true);
    expect(shouldShowGlobalBack('/orders/board')).toBe(true);
  });
});

describe('TopNavbar quick find', () => {
  const entries = [
    { path: '/a', label: 'Day Book', trail: 'Money › Accounts & UPI' },
    { path: '/b', label: 'Ledger', trail: 'Money › Account Reports' },
    { path: '/c', label: 'All Orders', trail: 'Orders › Orders Reports' },
  ];

  test('returns everything for an empty query', () => {
    expect(filterMenu(entries, '  ')).toHaveLength(3);
  });

  test('matches every term against label and trail', () => {
    expect(filterMenu(entries, 'money led').map((e) => e.path)).toEqual(['/b']);
    expect(filterMenu(entries, 'ORDERS').map((e) => e.path)).toEqual(['/c']);
  });
});

describe('TopNavbar page title', () => {
  const sections = [{ label: 'My Work', items: [
    { path: '/attendance', label: 'Attendance' },
    { path: '/attendance/report', label: 'Attendance Report' },
  ] }];

  test('names the closest menu entry, and the open tab on Home', () => {
    expect(currentPageTitle(sections, '/attendance/report')).toEqual({ section: 'My Work', label: 'Attendance Report' });
    expect(currentPageTitle(sections, ROUTES.HOME, 'Workflow')).toEqual({ section: 'Home', label: 'Workflow' });
    expect(currentPageTitle(sections, ROUTES.RECEIPT)?.label).toBe('Receipt');
    expect(currentPageTitle(sections, '/nowhere')).toBeNull();
  });
});

describe('Sidebar current page', () => {
  const sections = [
    { section: 'my-work', items: [{ path: '/attendance' }] },
    { section: 'admin', items: [{ path: '/attendance/report' }] },
  ];

  test('is the closest entry, including pages underneath it', () => {
    expect(findCurrentItem(sections, '/attendance/report').section.section).toBe('admin');
    expect(findCurrentItem(sections, '/attendance/2026').section.section).toBe('my-work');
    expect(findCurrentItem(sections, '/attendancex')).toBeNull();
  });
});
