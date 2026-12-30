import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import HomeTabsBar from './HomeTabsBar';
import { useHomeTabsBar } from '../hooks/useHomeTabsBar';
import { getVisibleHomeTabs, HOME_TAB_STORAGE_KEY, resolveHomeTab } from '../Pages/homeTabs';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ userName: 'tester', userGroup: 'Admin User', permissions: {} }),
}));

function Bar() {
  const { pathname, search } = useLocation();
  const { tabs, activeTab } = useHomeTabsBar();
  return <><HomeTabsBar tabs={tabs} activeTab={activeTab} /><output>{pathname + search}</output></>;
}
const renderAt = (path) => render(<MemoryRouter initialEntries={[path]}><Bar /></MemoryRouter>);

beforeEach(() => sessionStorage.clear());

describe('home tabs row', () => {
  test('a tab opens from any page and is then highlighted', () => {
    renderAt('/accounts/ledger');
    expect(screen.queryByRole('tab', { selected: true })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Pending Bills' }));
    expect(screen.getByText('/home?tab=pendingBills')).toBeInTheDocument();
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Pending Bills');
  });

  test('the Dashboard opens first on Home', () => {
    renderAt('/home');
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Dashboard');
  });
});

describe('resolveHomeTab', () => {
  const tabs = getVisibleHomeTabs({});
  test('a link wins over the last used tab, which wins over the default', () => {
    sessionStorage.setItem(HOME_TAB_STORAGE_KEY, 'attendance');
    expect(resolveHomeTab({ search: '?tab=orders' }, tabs)).toBe('orders');
    expect(resolveHomeTab({ search: '' }, tabs)).toBe('attendance');
  });
  test('the inbox is only in the Workflow app', () => {
    expect(tabs.map((tab) => tab.id)).not.toContain('inbox');
    expect(getVisibleHomeTabs({}, { app: true }).map((tab) => tab.id)).toContain('inbox');
  });
  test('returning from Gmail opens Team Follow-up', () => {
    expect(resolveHomeTab({ search: '?printSentGmail=connected' }, tabs)).toBe('teamFollowup');
  });
  test('a tab the user may not open falls back', () => {
    const noAccounts = getVisibleHomeTabs({ canViewAccounts: false });
    expect(resolveHomeTab({ search: '?tab=dayBook' }, noAccounts)).toBe('dashboard');
  });
});
