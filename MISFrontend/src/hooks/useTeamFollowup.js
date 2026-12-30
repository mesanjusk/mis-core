import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../constants/routes';
import { mayUseHomeTab } from '../Pages/homeTabs';

/**
 * Team Follow-up is a popup over Workflow with an address of its own, so links
 * to it, My Work on phones and the return from connecting Gmail still open it.
 */
export function useTeamFollowup() {
  const location = useLocation();
  const { permissions } = useAuth();
  const allowed = mayUseHomeTab(permissions, 'teamFollowup');
  return useMemo(() => {
    const params = new URLSearchParams(location.search);
    const gmailResult = params.get('printSentGmail') || '';
    const wanted = params.get('tab') === 'teamFollowup' || ['connected', 'cancelled', 'error'].includes(gmailResult);
    const view = params.get('followup');
    // A new object for every visit, so the same link opens its view again.
    return { allowed, open: allowed && wanted && location.pathname === ROUTES.HOME, view: view ? { id: view } : null, gmailResult };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- location.key: one visit
  }, [allowed, location.key, location.pathname, location.search]);
}
