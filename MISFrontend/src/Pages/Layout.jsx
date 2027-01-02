import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import KeepAliveOutlet from '../Components/KeepAliveOutlet';
import {
  Alert,
  BottomNavigation,
  BottomNavigationAction,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import ChatRoundedIcon from '@mui/icons-material/ChatRounded';
import HomeRoundedIcon from '@mui/icons-material/HomeRounded';
import AssignmentRoundedIcon from '@mui/icons-material/AssignmentRounded';
import PaymentsRoundedIcon from '@mui/icons-material/PaymentsRounded';
import ReceiptLongRoundedIcon from '@mui/icons-material/ReceiptLongRounded';
import Sidebar, { SIDEBAR_MINI_WIDTH, SIDEBAR_WIDTH } from '../Components/Sidebar';
import TopNavbar from '../Components/TopNavbar';
import { NAVBAR_HEIGHT } from '../Components/navStyles';
import FloatingButtons from '../Components/FloatingButtons';
import CustomizeDialog from '../Components/CustomizeDialog';
import OfflineBar, { OFFLINE_BAR_HEIGHT, barText } from '../offline/OfflineBar';
import { offlineState, useOfflineState } from '../offline/status';
import axios from '../apiClient';
import { startGoogleDriveConnect } from '../utils/googleDriveConnect';
import { ROUTES } from '../constants/routes';
import { itemForPath } from '../constants/sidebarMenu';
import { visibleSectionItems } from '../constants/navVisibility';
import { normalizeRoleKey } from '../constants/roles';
import { pathMatches } from '../hooks/useNavMenu';
import { homeTabPath, MY_TASKS_PATH } from './homeTabPath';
import { useAuth } from '../context/AuthContext';
import { usePermission } from '../hooks/usePermission';
import { HOME_TABS_HEIGHT, useHomeTabsBar } from '../hooks/useHomeTabsBar';
import { useTeamFollowup } from '../hooks/useTeamFollowup';
import Popup from '../Components/Popup';
import TeamFollowupHome from './TeamFollowupHome';


const SIDEBAR_KEY = 'sidebar_mini';

/** The saved choice, or icons only on screens too narrow for the full menu. */
const initialMini = () => {
  const saved = localStorage.getItem(SIDEBAR_KEY);
  return saved === null ? window.innerWidth < 1200 : saved === '1';
};

export const DashboardCustomizeCtx = createContext(null);
export const useDashboardCustomize = () => useContext(DashboardCustomizeCtx);

export default function Layout() {
  const navigate = useNavigate();
  const location = useLocation();
  const [driveChecking, setDriveChecking] = useState(false);
  const [driveDialogOpen, setDriveDialogOpen] = useState(false);
  const [driveStatus, setDriveStatus] = useState(null);

  /* Customize drawer — controlled here so right sidebar can trigger it */
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const openCustomize = useCallback(() => setCustomizeOpen(true), []);
  const closeCustomize = useCallback(() => setCustomizeOpen(false), []);

  const homeTabs = useHomeTabsBar();
  const offlineBar = Boolean(barText(useOfflineState()));
  const team = useTeamFollowup();

  const [mini, setMini] = useState(initialMini);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const changeMini = useCallback((next) => {
    setMini(next);
    localStorage.setItem(SIDEBAR_KEY, next ? '1' : '0');
  }, []);

  const canCreateOrders = usePermission('canCreateOrders');

  const openGoogleDriveReconnect = () => {
    startGoogleDriveConnect(window.location.href);
  };

  const handleNewOrderClick = useCallback(async () => {
    // The server makes the Drive file when the order is sent.
    if (!offlineState().online) { navigate(ROUTES.ORDERS_NEW); return; }
    try {
      setDriveChecking(true);
      const response = await axios.get('/api/google-drive/status', { params: { check: 1 } });
      const status = response?.data || {};
      setDriveStatus(status);

      const driveRequired = Boolean(status?.automationEnabled);
      const configMissing = !status?.templateFileIdConfigured || !status?.redirectUriConfigured;

      if (driveRequired && (!status?.connected || status?.reconnectRequired || configMissing)) {
        setDriveDialogOpen(true);
        return;
      }

      navigate(ROUTES.ORDERS_NEW);
    } catch (error) {
      if (!error.response) { navigate(ROUTES.ORDERS_NEW); return; }
      setDriveStatus({
        connected: false,
        reconnectRequired: true,
        message: error?.response?.data?.message || error?.message || 'Unable to check Google Drive status.',
      });
      setDriveDialogOpen(true);
    } finally {
      setDriveChecking(false);
    }
  }, [navigate]);

  const buttonsList = useMemo(
    () => [
      // "New Order" only for users who may create orders (admins always pass).
      ...(canCreateOrders
        ? [{ onClick: handleNewOrderClick, label: driveChecking ? 'Checking...' : 'New Order' }]
        : []),
      { onClick: () => navigate(ROUTES.RECEIPT), label: 'Receipt' },
      { onClick: () => navigate(ROUTES.PAYMENT), label: 'Payment' },
      { onClick: () => navigate(ROUTES.TASKS_NEW), label: 'Task' },
    ],
    [navigate, driveChecking, handleNewOrderClick, canCreateOrders],
  );

  // ── Mobile bottom navigation ────────────────────────────────────────────
  //
  // Five slots is the practical maximum for a bottom bar, so it carries what a
  // phone user actually works in; the rest is one tap away in the menu. A home
  // tab or page this user may not open is left out, or the next page
  // of its kind takes its place.
  const { permissions, userGroup } = useAuth();
  const roleKey = normalizeRoleKey(userGroup || localStorage.getItem('User_group') || '');

  const mobileTabs = useMemo(() => {
    const context = { roleKey, allowedGroups: permissions?.sidebarGroups || [] };
    const homeTab = (id) => homeTabs.tabs.some((tab) => tab.id === id);
    // The first of these pages this user may open.
    const page = (...paths) => visibleSectionItems(paths.map(itemForPath), context)[0]?.path;
    return [
      { id: 'home', label: 'Home', icon: <HomeRoundedIcon />, path: homeTabPath(homeTabs.tabs[0]?.id) },
      { id: 'my-work', label: 'My Work', icon: <AssignmentRoundedIcon />, path: team.allowed && MY_TASKS_PATH },
      { id: 'orders', label: 'Orders', icon: <ReceiptLongRoundedIcon />, path: homeTab('orders') ? homeTabPath('orders') : page(ROUTES.REPORTS_DELIVERY, ROUTES.INVOICES_LIST, ROUTES.REPORTS_CUSTOMERS) },
      { id: 'money', label: 'Money', icon: <PaymentsRoundedIcon />, path: page(ROUTES.LEDGER, ROUTES.DAY_BOOK, ROUTES.AGING_REPORT, ROUTES.REPORTS_BILLS) },
      { id: 'communicate', label: 'Chat', icon: <ChatRoundedIcon />, path: page(ROUTES.WHATSAPP) },
    ].filter((tab) => tab.path);
  }, [roleKey, permissions, homeTabs.tabs, team.allowed]);

  const bottomNavValue = useMemo(() => {
    const { pathname } = location;
    if (homeTabs.isHome) {
      const id = team.open ? 'my-work' : homeTabs.activeTab === 'orders' ? 'orders' : 'home';
      return mobileTabs.some((tab) => tab.id === id) ? id : 'home';
    }
    const match = mobileTabs.find((tab) => pathMatches(pathname, tab.path));
    if (match) return match.id;
    // `false` leaves every button unselected rather than lighting up the wrong one.
    return pathname.startsWith('/accounts') && mobileTabs.some((tab) => tab.id === 'money') ? 'money' : false;
  }, [location, mobileTabs, homeTabs.isHome, homeTabs.activeTab, team.open]);

  return (
    <DashboardCustomizeCtx.Provider
      value={{
        customizeOpen, openCustomize, closeCustomize,
      }}
    >
      <Box
        sx={{
          // Height of the phone's home tabs row; pages sized from the viewport subtract it.
          '--home-tabs-height': { xs: homeTabs.isHome ? `${HOME_TABS_HEIGHT}px` : '0px', md: homeTabs.isHome && !homeTabs.inSidebar ? `${HOME_TABS_HEIGHT}px` : '0px' },
          '--sidebar-width': { md: `${mini ? SIDEBAR_MINI_WIDTH : SIDEBAR_WIDTH}px` },
          '--topbar-height': { md: `${NAVBAR_HEIGHT + (offlineBar ? OFFLINE_BAR_HEIGHT : 0)}px` },
          height: '100dvh',
          bgcolor: 'background.default',
          display: 'flex',
          overflow: 'hidden',
        }}
      >

        <Sidebar
          mini={mini}
          onMiniChange={changeMini}
          mobileOpen={menuOpen}
          onMobileClose={() => setMenuOpen(false)}
          onSearch={() => setSearchOpen(true)}
        />

        {/* ── Main column: top bar + content ── */}
        <Box
          sx={{
            flexGrow: 1,
            minWidth: 0,
            height: '100dvh',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <OfflineBar />
          <TopNavbar onOpenMenu={() => setMenuOpen(true)} searchOpen={searchOpen} onSearchChange={setSearchOpen} />

          {/* Scrollable main content */}
          <Box
            component="main"
            sx={{
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              overflowX: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              pt: 1,
              pb: { xs: '72px', md: 0 },
              scrollBehavior: 'smooth',
            }}
          >
            <Box sx={{ flex: 1, minHeight: 0, maxWidth: 1700, mx: 'auto', width: '100%', px: { xs: 0.65, md: 1 } }}>
              {/* Keep every visited authenticated route mounted. Returning to
                  Orders, Customers, Accounts, Reports, Admin, Social, etc.
                  restores the exact screen instance instead of remounting and
                  re-fetching it. Page-toggle enforcement happens per cached
                  route inside KeepAliveOutlet. */}
              <KeepAliveOutlet />
            </Box>
          </Box>

          {/* Floating speed-dial */}
          <FloatingButtons buttonsList={buttonsList} />
        </Box>

        {/* Here and not in Home, which stays mounted behind other pages. */}
        <Popup open={team.open} title="Team Follow-up" subtitle="Pending orders, print emails, attendance and tasks" maxWidth="lg"
          onClose={() => navigate(homeTabPath('workflow'), { replace: true })}>
          <TeamFollowupHome showTitle={false} gmailConnectionResult={team.gmailResult} openView={team.view} />
        </Popup>

        {/* ── Customize navigation dialog ── */}
        <CustomizeDialog open={customizeOpen} onClose={closeCustomize} />

        {/* ── Google Drive reconnect dialog ── */}
        <Dialog open={driveDialogOpen} onClose={() => setDriveDialogOpen(false)} fullWidth maxWidth="xs">
          <DialogTitle>Google Drive reconnect required</DialogTitle>
          <DialogContent>
            <Stack spacing={1.2} sx={{ pt: 0.5 }}>
              <Alert severity="warning" sx={{ borderRadius: 2 }}>
                New order file copy is enabled, but Google Drive is not ready. Reconnect Google Drive before creating a
                new order.
              </Alert>
              <Typography variant="body2" color="text.secondary">
                {driveStatus?.message ||
                  'Google Drive token is missing, expired, revoked, or configuration is incomplete.'}
              </Typography>
              {!driveStatus?.templateFileIdConfigured && driveStatus?.automationEnabled ? (
                <Alert severity="error" sx={{ borderRadius: 2 }}>
                  DRIVE_TEMPLATE_FILE_ID is missing in backend environment.
                </Alert>
              ) : null}
              {!driveStatus?.redirectUriConfigured && driveStatus?.automationEnabled ? (
                <Alert severity="error" sx={{ borderRadius: 2 }}>
                  GOOGLE_REDIRECT_URI is missing in backend environment.
                </Alert>
              ) : null}
            </Stack>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setDriveDialogOpen(false)}>Close</Button>
            <Button
              variant="contained"
              onClick={openGoogleDriveReconnect}
              disabled={!driveStatus?.redirectUriConfigured && driveStatus?.automationEnabled}
            >
              Reconnect Google Drive
            </Button>
          </DialogActions>
        </Dialog>

        {/* ── Mobile: Bottom navigation ── */}
        <Paper
          elevation={0}
          sx={(t) => ({
            position: 'fixed',
            left: 0,
            right: 0,
            bottom: 0,
            display: { xs: 'block', md: 'none' },
            zIndex: 1200,
            background: 'rgba(255,255,255,0.97)',
            backdropFilter: 'blur(20px)',
            borderTop: `1px solid ${alpha(t.palette.primary.main, 0.12)}`,
            boxShadow: '0 -4px 24px rgba(0,0,0,0.06)',
          })}
        >
          <BottomNavigation
            showLabels
            value={bottomNavValue}
            onChange={(_, next) => navigate(mobileTabs.find((tab) => tab.id === next).path)}
            sx={(t) => ({
              height: 64,
              bgcolor: 'transparent',
              px: 0.5,
              '& .MuiBottomNavigationAction-root': {
                minWidth: 0,
                px: 0.25,
                py: 0.75,
                borderRadius: 2,
                transition: 'all 0.2s ease',
                color: t.palette.text.secondary,
                '& .MuiBottomNavigationAction-label': {
                  fontSize: '0.65rem',
                  fontWeight: 600,
                  transition: 'font-size 0.2s',
                  '&.Mui-selected': {
                    fontSize: '0.68rem',
                  },
                },
              },
              '& .Mui-selected': {
                color: `${t.palette.primary.main} !important`,
              },
            })}
          >
            {mobileTabs.map((tab) => (
              <BottomNavigationAction
                key={tab.id}
                label={tab.label}
                value={tab.id}
                icon={tab.icon}
              />
            ))}
          </BottomNavigation>
        </Paper>
      </Box>
    </DashboardCustomizeCtx.Provider>
  );
}
