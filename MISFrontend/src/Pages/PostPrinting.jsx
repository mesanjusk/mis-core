import { lazy, Suspense, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { Box, LinearProgress, Tab, Tabs } from '@mui/material';
import { ADMIN_ROLES, isRoleAllowed } from '../constants/roles';
import { useRoleKey } from '../hooks/useRouteAccess';

const Orders = lazy(() => import('./PostPrintingControl'));
const Jobs = lazy(() => import('./PostPrintingJob'));

/**
 * Post-printing on one page: the orders waiting for it, and the contractors'
 * jobs. Office staff work with the orders; the jobs are for admins.
 */
export default function PostPrinting() {
  const isAdmin = isRoleAllowed(ADMIN_ROLES, useRoleKey());
  const { key } = useLocation();
  const [searchParams] = useSearchParams();
  const order = searchParams.get('order');
  const [picked, setPicked] = useState({ view: 'jobs', key });
  // "Add job" on an order opens the jobs with that order filled in.
  const view = !isAdmin ? 'orders' : order && picked.key !== key ? 'jobs' : picked.view;

  return (
    <Box>
      {isAdmin && (
        <Tabs value={view} onChange={(_, next) => setPicked({ view: next, key })} aria-label="Post-printing views" sx={{ px: { xs: 1, md: 2 } }}>
          <Tab value="jobs" label="Jobs" />
          <Tab value="orders" label="Orders in post-printing" />
        </Tabs>
      )}
      <Suspense fallback={<LinearProgress />}>
        {view === 'jobs' ? <Jobs key={order || 'all'} /> : <Orders canAddJobs={isAdmin} />}
      </Suspense>
    </Box>
  );
}
