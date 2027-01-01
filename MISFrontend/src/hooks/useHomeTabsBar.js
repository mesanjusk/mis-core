import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../constants/routes';
import { useNavMenu } from './useNavMenu';
import { useIsAdmin } from './useRouteAccess';
import { getVisibleHomeTabs, resolveHomeTab } from '../Pages/homeTabs';

export const HOME_TABS_HEIGHT = 44;

/** The home tabs this user may open, and which one is on screen. */
export function useHomeTabsBar() {
  const location = useLocation();
  const { permissions } = useAuth();
  const admin = useIsAdmin();
  const inSidebar = useNavMenu().some(({ section }) => section === 'home');
  const tabs = useMemo(() => getVisibleHomeTabs(permissions, { admin }), [permissions, admin]);
  const isHome = location.pathname === ROUTES.HOME;

  return {
    tabs,
    isHome,
    inSidebar,
    activeTab: isHome ? resolveHomeTab(location, tabs) : null,
  };
}
