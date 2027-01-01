import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, test, vi } from 'vitest';
import HomeTabsBar from './HomeTabsBar';
import { useHomeTabsBar } from '../hooks/useHomeTabsBar';
import { getVisibleHomeTabs, mayUseHomeTab, resolveHomeTab } from '../Pages/homeTabs';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ userName: 'tester', userGroup: 'Admin User', permissions: {} }),
}));

function Bar() {
  const { pathname, search } = useLocation();
  const { tabs, activeTab } = useHomeTabsBar();
  return <><HomeTabsBar tabs={tabs} activeTab={activeTab} /><output>{pathname + search}</output></>;
}
const renderAt = (path) => render(<MemoryRouter initialEntries={[path]}><Bar /></MemoryRouter>);

describe('home tabs row', () => {
  test('a tab opens from any page and is then highlighted', () => {
    renderAt('/accounts/ledger');
    expect(screen.queryByRole('tab', { selected: true })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Pending Bills' }));
    expect(screen.getByText('/home?tab=pendingBills')).toBeInTheDocument();
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Pending Bills');
  });

  test('Workflow opens first on Home', () => {
    renderAt('/home');
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Workflow');
  });
});

describe('resolveHomeTab', () => {
  const tabs = getVisibleHomeTabs({});
  test('a link opens its tab, and Home itself is Workflow', () => {
    expect(resolveHomeTab({ search: '?tab=orders' }, tabs)).toBe('orders');
    expect(resolveHomeTab({ search: '' }, tabs)).toBe('workflow');
  });
  test('the inbox is only in the Workflow app', () => {
    expect(tabs.map((tab) => tab.id)).not.toContain('inbox');
    expect(getVisibleHomeTabs({}, { app: true }).map((tab) => tab.id)).toContain('inbox');
  });
  test('the dashboard and Team Follow-up are on Workflow, and tabs of their own in the app', () => {
    for (const search of ['?tab=dashboard', '?tab=teamFollowup', '?printSentGmail=connected']) expect(resolveHomeTab({ search }, tabs)).toBe('workflow');
    expect(tabs.map((tab) => tab.id)).not.toContain('teamFollowup');
    expect(getVisibleHomeTabs({}, { app: true }).map((tab) => tab.id)).toEqual(expect.arrayContaining(['dashboard', 'teamFollowup']));
  });
  test('a tab the user may not open falls back', () => {
    const noAccounts = getVisibleHomeTabs({ canViewAccounts: false });
    expect(resolveHomeTab({ search: '?tab=dayBook' }, noAccounts)).toBe('workflow');
  });
  test('only an admin has Attendance', () => {
    expect(getVisibleHomeTabs({}).map((tab) => tab.id)).not.toContain('attendance');
    expect(getVisibleHomeTabs({}, { admin: true }).map((tab) => tab.id)).toContain('attendance');
  });
  test('someone without the board still has the home screen', () => {
    const permissions = { allowedWidgets: ['orders'] };
    expect(getVisibleHomeTabs(permissions).map((tab) => tab.id)).toEqual(['workflow', 'orders', 'paymentFollowup', 'pendingBills']);
    expect(mayUseHomeTab(permissions, 'workflow')).toBe(false);
  });
});
