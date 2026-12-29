import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../constants/routes';
import { getVisibleHomeTabs, resolveHomeTab } from '../Pages/homeTabs';
import { useNavMenu } from './useNavMenu';

export const HOME_TABS_HEIGHT = 44;

/** The home tabs this user may open, and which one is on screen. */
export function useHomeTabsBar() {
  const location = useLocation();
  const { permissions } = useAuth();
  const sections = useNavMenu();
  const tabs = useMemo(() => getVisibleHomeTabs(permissions), [permissions]);
  const isHome = location.pathname === ROUTES.HOME;

  return {
    tabs,
    isHome,
    activeTab: isHome ? resolveHomeTab(location, tabs) : null,
    // Someone who hid Home from the menu sees the tabs only on Home itself.
    visible: isHome || sections.some(({ section }) => section === 'home'),
  };
}
