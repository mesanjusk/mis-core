import { Navigate, useLocation } from 'react-router-dom';

import Notice from '../Components/Notice';
import { ROUTES } from '../constants/routes';
import { useIsAuthenticated } from '../hooks/useRouteAccess';

/** What a browser without a login sees: there is nothing to sign in with here. */
export default function Closed() {
  const { state } = useLocation();
  if (useIsAuthenticated()) return <Navigate to={ROUTES.HOME} replace />;
  // The SK Workflow phone app has no address bar to type the admin address in.
  if (navigator.userAgent.endsWith(' SKWorkflow/2.0')) {
    return <Navigate to={ROUTES.ADMIN_LOGIN} replace state={state || { from: ROUTES.WORKFLOW_APP }} />;
  }
  return (
    <Notice title="SK Digital MIS">
      The MIS opens only on the office PCs. If this is an office PC, ask the admin for its link. For attendance, scan the QR in the office with your phone.
    </Notice>
  );
}
