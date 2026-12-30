import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  InputAdornment,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
  useMediaQuery,
} from '@mui/material';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import { fetchWhatsAppStatus } from '../services/whatsappCloudService';
import { parseApiError } from '../utils/parseApiError';
import { ErrorState, FilterToolbar, LoadingSkeleton, SectionCard } from '../Components/ui';
import WhatsAppProjectHub from '../Components/whatsappCloud/WhatsAppProjectHub';
import { getVisibleHomeTabs } from './homeTabs';
import { useAuth } from '../context/AuthContext';

const MessagesPanel = lazy(() => import('../Components/whatsappCloud/MessagesPanel'));
const SanjuskInbox = lazy(() => import('./HomeInbox'));
const SendMessagePanel = lazy(() => import('../Components/whatsappCloud/SendMessagePanel'));
const WhatsAppAttendanceSettings = lazy(() => import('../Components/whatsappCloud/WhatsAppAttendanceSettings'));
const WhatsAppMessageTemplates = lazy(() => import('../Components/whatsappCloud/WhatsAppMessageTemplates'));

const navItems = [
  { key: 'inbox',            label: 'Chats' },
  { key: 'templates',        label: 'Templates' },
  { key: 'messageTemplates', label: 'Message Text' },
  { key: 'settings',         label: 'Settings' },
];

// The chats of the SanjuSK account (Advance → WhatsApp API); Chats are the direct Meta account's.
const sanjuskNavItem = { key: 'sanjusk', label: 'SanjuSK Chats' };

const adminNavItems = [
  { key: 'projectHub',      label: '🗂 Project Hub' },
];

const getFriendlyStatusError = (error) => {
  const statusCode = error?.response?.status;
  if (statusCode === 401 || statusCode === 403) return 'Token expired. Please sign in again.';
  if (!error?.response) return 'Network issue. Please check your internet connection.';
  if (statusCode >= 500) return 'Server error while checking WhatsApp status.';
  return parseApiError(error, 'Unable to check WhatsApp status right now.');
};

export default function WhatsAppCloudDashboard() {
  const isDesktop = useMediaQuery((theme) => theme.breakpoints.up('md'));
  const { isSuperAdmin, permissions } = useAuth();
  const canOpenInbox = getVisibleHomeTabs(permissions, { app: true }).some(({ id }) => id === 'inbox');
  const visibleNavItems = useMemo(
    () => [
      navItems[0], ...(canOpenInbox ? [sanjuskNavItem] : []), ...navItems.slice(1),
      ...(isSuperAdmin ? adminNavItems : []),
    ],
    [isSuperAdmin, canOpenInbox],
  );
  // ?tab=templates lets the retired standalone send page redirect
  // straight to the Templates tab here.
  const [searchParams] = useSearchParams();
  const initialTab = ['inbox', ...(canOpenInbox ? ['sanjusk'] : []), 'templates', 'messageTemplates', 'settings'].includes(searchParams.get('tab'))
    ? searchParams.get('tab')
    : 'inbox';
  const [activeTab, setActiveTab] = useState(initialTab);
  const [mountedTabs, setMountedTabs] = useState(() => new Set([initialTab]));
  const [search, setSearch] = useState('');
  const [connectionState, setConnectionState] = useState('loading');
  const [connectionStatus, setConnectionStatus] = useState('Checking...');
  const [statusError, setStatusError] = useState('');
  const [lastCheckedAt, setLastCheckedAt] = useState(null);
  const [statusTick, setStatusTick] = useState(0);

  useEffect(() => {
    let active = true;

    const refreshConnectionStatus = async () => {
      if (!active) return;

      setConnectionState((prev) => (prev === 'connected' || prev === 'disconnected' ? prev : 'loading'));
      setStatusError('');

      try {
        const res = await fetchWhatsAppStatus();
        const data = res?.data;
        const isConnected = data?.status === 'connected' || (Array.isArray(data?.data) && data.data.some((acc) => acc?.status === 'connected'));

        if (!active) return;
        setConnectionState(isConnected ? 'connected' : 'disconnected');
        setConnectionStatus(isConnected ? 'Connected' : 'Disconnected');
      } catch (error) {
        if (!active) return;
        setConnectionState('error');
        setConnectionStatus('Unavailable');
        setStatusError(getFriendlyStatusError(error));
      } finally {
        if (active) setLastCheckedAt(new Date());
      }
    };

    refreshConnectionStatus();
    const interval = setInterval(refreshConnectionStatus, 12000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [statusTick]);

  const handleTabChange = (_event, value) => {
    setActiveTab(value);
    setMountedTabs((current) => {
      if (current.has(value)) return current;
      const updated = new Set(current);
      updated.add(value);
      return updated;
    });
  };

  const renderPanel = (tabKey) => {
    if (tabKey === 'inbox') return <MessagesPanel search={search} />;
    if (tabKey === 'sanjusk') return <Box sx={{ height: '100%', p: 1 }}><SanjuskInbox search={search} /></Box>;
    if (tabKey === 'templates') return <SendMessagePanel />;
    if (tabKey === 'messageTemplates') return <WhatsAppMessageTemplates />;
    if (tabKey === 'projectHub' && isSuperAdmin) return <WhatsAppProjectHub />;
    return <WhatsAppAttendanceSettings />;
  };

  const connectionChipColor =
    connectionState === 'connected'
      ? 'success'
      : connectionState === 'loading'
        ? 'warning'
        : 'error';

  return (
    <Box sx={{ px: { xs: 0.5, md: 1 }, pb: { xs: 0.5, md: 0.75 } }}>
      <SectionCard
        contentSx={{
          p: 0,
          height: { xs: 'calc(100dvh - 8.3rem - var(--home-tabs-height, 0px))', md: 'calc(100dvh - 7.4rem - var(--home-tabs-height, 0px))' },
          minHeight: { xs: 520, md: 620 },
        }}
      >
        <Box
          sx={{
            display: 'flex',
            height: '100%',
            minHeight: 0,
            overflow: 'hidden',
            borderRadius: 1.5,
            bgcolor: 'background.paper',
          }}
        >
          <Box
            sx={{
              width: 220,
              borderRight: '1px solid var(--crm-border)',
              bgcolor: 'background.paper',
              color: 'text.primary',
              p: 1.5,
              display: { xs: 'none', md: 'block' },
            }}
          >
            <Typography variant="subtitle1" fontWeight={700} color="text.primary">
              WhatsApp
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Web-style workspace
            </Typography>

            <Tabs
              orientation="vertical"
              variant="scrollable"
              value={activeTab}
              onChange={handleTabChange}
              sx={{
                mt: 1.25,
                '& .MuiTabs-flexContainer': { gap: 0.75 },
                '& .MuiTabs-indicator': { left: 0, width: 3, borderRadius: 4, bgcolor: 'primary.main' },
              }}
            >
              {visibleNavItems.map((item) => (
                <Tab
                  key={item.key}
                  value={item.key}
                  label={item.label}
                  disableRipple
                  sx={{
                    alignItems: 'flex-start',
                    justifyContent: 'center',
                    textAlign: 'left',
                    textTransform: 'none',
                    fontWeight: 600,
                    fontSize: '0.82rem',
                    px: 1.25,
                    py: 0.9,
                    borderRadius: 1.5,
                    minHeight: 38,
                    color: 'text.secondary',
                    '&.Mui-selected': {
                      bgcolor: 'action.selected',
                      color: 'primary.main',
                    },
                  }}
                />
              ))}
            </Tabs>
          </Box>

          <Stack sx={{ minWidth: 0, flex: 1, bgcolor: 'background.default' }}>
            <FilterToolbar>
              <TextField
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search or start new chat"
                size="small"
                sx={{ minWidth: { xs: '100%', sm: 320 }, flex: { md: 1 } }}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchRoundedIcon fontSize="small" />
                    </InputAdornment>
                  ),
                }}
              />

              <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
                <Chip
                  color={connectionChipColor}
                  size="small"
                  label={
                    connectionState === 'loading' ? (
                      <Stack direction="row" alignItems="center" spacing={0.75}>
                        <CircularProgress size={12} color="inherit" />
                        <span>WhatsApp {connectionStatus}</span>
                      </Stack>
                    ) : `WhatsApp ${connectionStatus}`
                  }
                />
                <Typography variant="caption" color="text.secondary">
                  {lastCheckedAt
                    ? `Last checked ${lastCheckedAt.toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}`
                    : 'Checking status...'}
                </Typography>
                <Button
                  size="small"
                  startIcon={<RefreshRoundedIcon fontSize="small" />}
                  onClick={() => setStatusTick((prev) => prev + 1)}
                >
                  Refresh
                </Button>
              </Stack>

              <Tabs
                value={activeTab}
                onChange={handleTabChange}
                variant="scrollable"
                scrollButtons="auto"
                allowScrollButtonsMobile
                sx={{
                  display: { xs: 'flex', md: 'none' },
                  minHeight: 34,
                  mt: 0.25,
                  '& .MuiTabs-indicator': { height: 2, borderRadius: 2, bgcolor: 'primary.main' },
                  '& .MuiTab-root': {
                    minHeight: 34,
                    px: 1.25,
                    py: 0.5,
                    minWidth: 'fit-content',
                    borderRadius: 999,
                    border: '1px solid var(--crm-border)',
                    textTransform: 'none',
                    fontWeight: 600,
                    fontSize: '0.78rem',
                    mr: 0.75,
                  },
                  '& .MuiTab-root.Mui-selected': {
                    color: 'primary.dark',
                    bgcolor: 'action.selected',
                    borderColor: 'primary.main',
                  },
                }}
              >
                {visibleNavItems.map((item) => (
                  <Tab key={item.key} label={item.label} value={item.key} disableRipple />
                ))}
              </Tabs>
            </FilterToolbar>

            {statusError ? <ErrorState message={statusError} /> : null}

            <Box sx={{ minHeight: 0, flex: 1, overflow: 'hidden', position: 'relative' }}>
              {visibleNavItems
                .filter((item) => item.key === activeTab || mountedTabs.has(item.key))
                .map((item) => {
                  const isActive = item.key === activeTab;
                  return (
                    <Box
                      key={item.key}
                      role="tabpanel"
                      aria-hidden={!isActive}
                      sx={{ display: isActive ? 'block' : 'none', height: '100%', minHeight: 0 }}
                    >
                      <Suspense fallback={<LoadingSkeleton lines={isDesktop ? 9 : 7} />}>
                        {renderPanel(item.key)}
                      </Suspense>
                    </Box>
                  );
                })}
            </Box>
          </Stack>
        </Box>
      </SectionCard>
    </Box>
  );
}