import { lazy, Suspense, useEffect, useState } from 'react';
import { Box, LinearProgress, Stack, Tab, Tabs, Typography } from '@mui/material';
import { useAuth } from '../context/AuthContext';
import { ADMIN_ROLES, canViewPrintSent, isRoleAllowed } from '../constants/roles';
import { useRoleKey } from '../hooks/useRouteAccess';

const PendingByAssigned = lazy(() => import('../Components/dashboard/PendingByAssignedWidget'));
const PrintSent = lazy(() => import('./PrintSent'));
const PrintGmailSettings = lazy(() => import('./PrintGmailSettings'));
const Team = lazy(() => import('../Components/dashboard/WorkflowTeam'));
const MyTasks = lazy(() => import('./userTask'));

const ADMIN_VIEWS = [
  ['orders', 'Pending Orders'], ['printSent', 'Print Sent'], ['team', 'Team'],
  ['mine', 'My Tasks'], ['settings', 'Print Settings'],
];

export default function TeamFollowupHome({ active = true, gmailConnectionResult = '', openView = null, showTitle = true }) {
  const { permissions, userName } = useAuth();
  const role = useRoleKey();
  const isAdmin = isRoleAllowed(ADMIN_ROLES, role);
  const [selected, setSelected] = useState(gmailConnectionResult && isAdmin ? 'settings' : isAdmin ? 'orders' : 'mine');
  // A link to one view, such as My Tasks; a new object for every visit.
  useEffect(() => { if (openView?.id) setSelected(openView.id); }, [openView]);
  const visibleViews = ADMIN_VIEWS.filter(([id]) => (isAdmin
    ? id !== 'settings' || permissions?.canUseEmail !== false
    : id === 'mine' || (id === 'printSent' && canViewPrintSent(role))));
  const view = visibleViews.some(([id]) => id === selected) ? selected : visibleViews[0][0];
  if (!active) return null;

  return (
    <Stack spacing={1.25} sx={{ '& .MuiTableCell-root': { py: 0.75 }, '& .MuiButton-root': { textTransform: 'none' } }}>
      {showTitle && <Box>
        <Typography variant="h6" fontWeight={800}>Team Follow-up</Typography>
        <Typography variant="body2" color="text.secondary">Pending orders, print emails, attendance and tasks.</Typography>
      </Box>}
      {visibleViews.length > 1 && (
        <Tabs value={view} onChange={(_, next) => setSelected(next)} variant="scrollable" scrollButtons="auto" allowScrollButtonsMobile aria-label="Team follow-up views"
          sx={{ minHeight: 40, borderBottom: 1, borderColor: 'divider', '& .MuiTab-root': { minHeight: 40, px: 1.5, textTransform: 'none', fontWeight: 700, fontSize: '0.78rem' } }}>
          {visibleViews.map(([id, label]) => <Tab key={id} value={id} label={label} />)}
        </Tabs>
      )}
      <Suspense fallback={<LinearProgress />}>
        {view === 'orders' && <PendingByAssigned compact />}
        {view === 'printSent' && <PrintSent />}
        {view === 'team' && <Team userName={userName} />}
        {view === 'mine' && <MyTasks />}
        {view === 'settings' && <PrintGmailSettings connectionResult={gmailConnectionResult} />}
      </Suspense>
    </Stack>
  );
}
