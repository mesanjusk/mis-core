import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Box, Paper, LinearProgress } from '@mui/material';
import { useAuth } from '../context/AuthContext';
import WorkflowWidget from '../Components/dashboard/WorkflowWidget';
import { getVisibleHomeTabs, HOME_TAB_PRELOADERS, HOME_TAB_STORAGE_KEY, resolveHomeTab } from './homeTabs';

/** The home tabs' content. The tabs themselves are in the sidebar, or in HomeTabsBar on phones. */
export default function Home() {
  const navigate = useNavigate();
  const location = useLocation();
  const { userName, permissions } = useAuth();
  const [loggedInUser, setLoggedInUser] = useState(null);

  const visibleTabs = useMemo(() => getVisibleHomeTabs(permissions), [permissions]);
  const resolvedActiveTab = resolveHomeTab(location, visibleTabs);
  const [mountedTabs, setMountedTabs] = useState(() => new Set([resolvedActiveTab]));

  // Changing tab changes the location, so keep what a page handed over with it:
  // otherwise coming back to the tab would lose the customer or the message.
  const followup = useRef({ customerUuid: '', key: location.key });
  if (location.state?.openTab === 'paymentFollowup') {
    followup.current = { customerUuid: location.state.followupCustomerUuid || '', key: location.key };
  }
  const gmailResult = useRef('');
  gmailResult.current = new URLSearchParams(location.search).get('printSentGmail') || gmailResult.current;

  useEffect(() => {
    const user = location.state?.id || localStorage.getItem('User_name') || userName;
    if (!user) { navigate('/'); return; }
    setLoggedInUser(user);
  }, [location.state?.id, navigate, userName]);

  useEffect(() => {
    setMountedTabs((current) => (current.has(resolvedActiveTab) ? current : new Set([...current, resolvedActiveTab])));
    try { sessionStorage.setItem(HOME_TAB_STORAGE_KEY, resolvedActiveTab); } catch { /* preference only */ }
  }, [resolvedActiveTab]);

  useEffect(() => {
    if (!loggedInUser) return undefined;
    const preload = () => HOME_TAB_PRELOADERS.forEach((loader) => loader().catch(() => {}));
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(preload, { timeout: 2500 });
      return () => window.cancelIdleCallback?.(id);
    }
    const id = window.setTimeout(preload, 800);
    return () => window.clearTimeout(id);
  }, [loggedInUser]);

  if (!loggedInUser) return <LinearProgress sx={{ borderRadius: 1, mt: 2 }} />;
  const isInboxActive = resolvedActiveTab === 'inbox';

  return <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden', bgcolor: 'background.default' }}>
    <Box sx={{ flex: 1, minHeight: 0, overflow: isInboxActive ? 'hidden' : 'auto', px: { xs: 1, md: 1.5 }, py: 1.5 }}>
      <Paper
        elevation={0}
        sx={{
          borderRadius: 2.5,
          border: '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.paper',
          p: 1.5,
          minHeight: isInboxActive ? 0 : '100%',
          height: isInboxActive ? '100%' : 'auto',
          overflow: isInboxActive ? 'hidden' : 'visible',
          boxShadow: '0 1px 6px rgba(0,0,0,0.04)',
        }}
      >
        {visibleTabs.filter((tab) => tab.id === resolvedActiveTab || mountedTabs.has(tab.id)).map((tab) => {
          const TabComponent = tab.id === 'workflow' ? WorkflowWidget : tab.Component;
          const isActive = tab.id === resolvedActiveTab;
          const isInboxTab = tab.id === 'inbox';
          return (
            <Box
              key={tab.id}
              role="tabpanel"
              aria-hidden={!isActive}
              sx={{
                display: isActive ? 'block' : 'none',
                minHeight: isInboxTab ? 0 : '100%',
                height: isInboxTab ? '100%' : 'auto',
                overflow: isInboxTab ? 'hidden' : 'visible',
              }}
            >
              <Suspense fallback={<LinearProgress sx={{ borderRadius: 1 }} />}>
                <TabComponent {...(tab.id === 'dashboard' ? { active: isActive } : tab.id === 'teamFollowup' ? { active: isActive, gmailConnectionResult: gmailResult.current } : tab.id === 'paymentFollowup'
                  ? { initialCustomerUuid: followup.current.customerUuid, prefillKey: followup.current.key }
                  : {})} />
              </Suspense>
            </Box>
          );
        })}
      </Paper>
    </Box>
  </Box>;
}
