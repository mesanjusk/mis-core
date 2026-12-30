import PropTypes from 'prop-types';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  AppBar,
  Avatar,
  Box,
  Button,
  ButtonBase,
  Chip,
  Dialog,
  Divider,
  IconButton,
  InputAdornment,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Popover,
  TextField,
  Toolbar,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';

import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded';
import KeyboardArrowDownRoundedIcon from '@mui/icons-material/KeyboardArrowDownRounded';
import LogoutRoundedIcon from '@mui/icons-material/LogoutRounded';
import HomeRoundedIcon from '@mui/icons-material/HomeRounded';
import DashboardCustomizeRoundedIcon from '@mui/icons-material/DashboardCustomizeRounded';
import MenuRoundedIcon from '@mui/icons-material/MenuRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import BoltRoundedIcon from '@mui/icons-material/BoltRounded';

import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../constants/routes';
import { findCurrentItem, pathMatches, useNavMenu } from '../hooks/useNavMenu';
import { useNavCustomize } from '../hooks/useNavCustomize';
import { QUICK_ACTIONS, QUICK_LINKS, QUICK_PAGES, visibleQuickEntries } from '../constants/quickActions';
import { SIDEBAR_GROUPS } from '../constants/sidebarMenu';
import { useDashboardCustomize } from '../Pages/Layout';
import { NAVBAR_HEIGHT, SECTION_ICONS, groupHeadingSx, kbdSx } from './navStyles';
import AttendanceStatus from './dashboard/AttendanceStatus';
import HomeTabsBar from './HomeTabsBar';
import { useHomeTabsBar } from '../hooks/useHomeTabsBar';
import { LIVE_RELEASE } from '../utils/liveRelease';

export function shouldShowGlobalBack(pathname) {
  return ![ROUTES.HOME, ROUTES.DASHBOARD].includes(pathname);
}

/** One link inside the Quick menu. */
function MenuLink({ item, selected, onSelect }) {
  return (
    <MenuItem
      dense
      selected={selected}
      onClick={() => onSelect(item.path)}
      sx={(t) => ({
        fontSize: '0.82rem',
        fontWeight: selected ? 700 : 500,
        gap: 1.1,
        borderRadius: 1.5,
        mx: 0.5,
        py: 0.7,
        '&.Mui-selected': { bgcolor: alpha(t.palette.primary.main, 0.08), color: t.palette.primary.main },
        '&.Mui-selected:hover': { bgcolor: alpha(t.palette.primary.main, 0.12) },
      })}
    >
      <Box sx={{ color: selected ? 'primary.main' : 'text.secondary', display: 'flex', fontSize: 16 }}>{item.icon}</Box>
      {item.label}
    </MenuItem>
  );
}

MenuLink.propTypes = {
  item: PropTypes.shape({ path: PropTypes.string, label: PropTypes.string, icon: PropTypes.node }).isRequired,
  selected: PropTypes.bool,
  onSelect: PropTypes.func.isRequired,
};

/** Every reachable page in one flat list, for quick-find. */
function flattenMenu(sections) {
  const seen = new Set();
  const out = [];
  for (const section of sections) {
    if (section.directPath && !seen.has(section.directPath)) {
      seen.add(section.directPath);
      out.push({ path: section.directPath, label: section.label, icon: SECTION_ICONS[section.section], trail: section.label });
    }
    for (const item of section.items) {
      if (seen.has(item.path)) continue;
      seen.add(item.path);
      out.push({ ...item, trail: `${section.label} › ${item.groupLabel}` });
    }
  }
  return out;
}

export function filterMenu(entries, query) {
  const q = query.trim().toLowerCase();
  if (!q) return entries;
  const terms = q.split(/\s+/);
  return entries.filter((entry) => {
    const haystack = `${entry.label} ${entry.trail}`.toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}

/** Ctrl/⌘+K page finder over the whole menu. */
function QuickFind({ open, onClose, entries, onNavigate }) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const listRef = useRef(null);
  const results = useMemo(() => filterMenu(entries, query), [entries, query]);

  useEffect(() => { if (open) { setQuery(''); setCursor(0); } }, [open]);
  useEffect(() => { setCursor(0); }, [query]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${cursor}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  const go = (entry) => { if (!entry) return; onClose(); onNavigate(entry.path); };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(c + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); go(results[cursor]); }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      PaperProps={{ sx: { borderRadius: 3, position: 'absolute', top: { xs: 16, sm: '12vh' }, m: { xs: 1, sm: 4 } } }}
    >
      <Box sx={{ p: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
        <TextField
          autoFocus
          fullWidth
          size="small"
          placeholder="Search pages…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          inputProps={{ 'aria-label': 'Search pages' }}
          InputProps={{
            startAdornment: <InputAdornment position="start"><SearchRoundedIcon fontSize="small" /></InputAdornment>,
            endAdornment: <InputAdornment position="end"><Box component="kbd" sx={kbdSx}>Esc</Box></InputAdornment>,
          }}
        />
      </Box>
      <List ref={listRef} dense sx={{ maxHeight: '55vh', overflowY: 'auto', py: 0.5 }}>
        {results.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ px: 2.5, py: 3, textAlign: 'center' }}>
            No pages match “{query}”.
          </Typography>
        )}
        {results.map((entry, index) => (
          <ListItemButton
            key={entry.path}
            data-index={index}
            selected={index === cursor}
            onMouseEnter={() => setCursor(index)}
            onClick={() => go(entry)}
            sx={{ mx: 1, borderRadius: 1.5 }}
          >
            <ListItemIcon sx={{ minWidth: 34, color: 'text.secondary' }}>{entry.icon}</ListItemIcon>
            <ListItemText
              primary={entry.label}
              secondary={entry.trail}
              primaryTypographyProps={{ fontSize: '0.86rem', fontWeight: 600 }}
              secondaryTypographyProps={{ fontSize: '0.7rem' }}
            />
          </ListItemButton>
        ))}
      </List>
    </Dialog>
  );
}

QuickFind.propTypes = {
  open: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  entries: PropTypes.array.isRequired,
  onNavigate: PropTypes.func.isRequired,
};

const ALL_MENU_PATHS = new Set(SIDEBAR_GROUPS.flatMap((g) => g.items.map((i) => i.path)));

/**
 * Resolve the Quick menu (former right sidebar and footer) for the signed-in
 * user. A page that is in the main menu but hidden from this user there (role,
 * group or hidden-item rules) is hidden here too.
 */
function useQuickMenu(sections) {
  const { permissions } = useAuth();
  const { prefs } = useNavCustomize();
  return useMemo(() => {
    const visibleMenuPaths = new Set(sections.flatMap((s) => [s.directPath, ...s.items.map((i) => i.path)]));
    const isPathBlocked = (path) => ALL_MENU_PATHS.has(path) && !visibleMenuPaths.has(path);
    const base = { isPathBlocked };
    const actions = visibleQuickEntries(QUICK_ACTIONS, {
      ...base,
      adminHidden: permissions?.rightActionsHidden || [],
      userHidden: prefs.rightActionsHidden || [],
    });
    const links = visibleQuickEntries(QUICK_LINKS, {
      ...base,
      adminHidden: permissions?.rightLinksHidden || [],
      userHidden: prefs.rightLinksHidden || [],
    });
    const shown = new Set([...actions, ...links].map((e) => e.path));
    const pages = visibleQuickEntries(QUICK_PAGES, {
      ...base,
      adminHidden: permissions?.footerHidden || [],
      userHidden: prefs.footerHidden || [],
      excludePaths: shown,
    });
    return { actions, links, pages };
  }, [sections, permissions, prefs]);
}

/** "Quick" button: one-click actions as tiles, shortcuts and more pages. */
function QuickMenu({ actions, links, pages, pathname, onNavigate }) {
  const [anchorEl, setAnchorEl] = useState(null);
  const open = Boolean(anchorEl);
  if (!actions.length && !links.length && !pages.length) return null;

  const close = () => setAnchorEl(null);
  const run = (entry) => {
    close();
    onNavigate(entry.path);
  };

  return (
    <>
      <Tooltip title="Quick actions and shortcuts">
        <Button
          aria-label="Quick menu"
          aria-haspopup="true"
          aria-expanded={open ? 'true' : undefined}
          onClick={(e) => setAnchorEl(e.currentTarget)}
          startIcon={<BoltRoundedIcon fontSize="small" />}
          sx={(t) => ({
            textTransform: 'none',
            fontWeight: 700,
            fontSize: '0.78rem',
            height: 34,
            px: { xs: 0.75, md: 1.25 },
            minWidth: 0,
            borderRadius: 2,
            color: t.palette.primary.main,
            bgcolor: alpha(t.palette.primary.main, open ? 0.14 : 0.08),
            '& .MuiButton-startIcon': { mr: { xs: 0, md: 0.5 } },
            '&:hover': { bgcolor: alpha(t.palette.primary.main, 0.14) },
          })}
        >
          <Box component="span" sx={{ display: { xs: 'none', md: 'inline' } }}>Quick</Box>
        </Button>
      </Tooltip>
      <Popover
        open={open}
        anchorEl={anchorEl}
        onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        PaperProps={{
          sx: {
            width: 340,
            maxWidth: 'calc(100vw - 16px)',
            borderRadius: 2.5,
            border: '1px solid',
            borderColor: 'divider',
            boxShadow: '0 12px 32px rgba(15, 23, 42, 0.12)',
            mt: 0.75,
          },
        }}
      >
        {!!actions.length && (
          <Box sx={{ p: 1.25 }}>
            <Typography sx={{ ...groupHeadingSx, px: 0.5, pt: 0 }}>Actions</Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 0.75 }}>
              {actions.map((a) => (
                <ButtonBase
                  key={a.label}
                  onClick={() => run(a)}
                  sx={(t) => {
                    const c = t.palette.primary.main;
                    return {
                      flexDirection: 'column',
                      gap: 0.5,
                      py: 1.1,
                      px: 0.5,
                      borderRadius: 2,
                      border: `1px solid ${alpha(c, 0.18)}`,
                      bgcolor: alpha(c, 0.06),
                      color: c,
                      transition: 'background 0.15s, transform 0.15s',
                      '&:hover': { bgcolor: alpha(c, 0.12), transform: 'translateY(-1px)' },
                    };
                  }}
                >
                  {a.icon}
                  <Typography sx={{ fontSize: '0.7rem', fontWeight: 700, color: 'text.primary', textAlign: 'center', lineHeight: 1.15 }}>
                    {a.label}
                  </Typography>
                </ButtonBase>
              ))}
            </Box>
          </Box>
        )}
        {!!actions.length && !!links.length && <Divider />}
        {!!links.length && (
          <Box sx={{ py: 0.75 }}>
            <Typography sx={{ ...groupHeadingSx, pt: 0.25 }}>Shortcuts</Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
              {links.map((l) => (
                <MenuLink key={l.label} item={l} selected={pathMatches(pathname, l.path)} onSelect={() => run(l)} />
              ))}
            </Box>
          </Box>
        )}
        {(!!actions.length || !!links.length) && !!pages.length && <Divider />}
        {!!pages.length && (
          <Box sx={{ py: 0.75 }}>
            <Typography sx={{ ...groupHeadingSx, pt: 0.25 }}>More pages</Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
              {pages.map((l) => (
                <MenuLink key={l.label} item={l} selected={pathMatches(pathname, l.path)} onSelect={() => run(l)} />
              ))}
            </Box>
          </Box>
        )}
      </Popover>
    </>
  );
}

QuickMenu.propTypes = {
  actions: PropTypes.array.isRequired,
  links: PropTypes.array.isRequired,
  pages: PropTypes.array.isRequired,
  pathname: PropTypes.string.isRequired,
  onNavigate: PropTypes.func.isRequired,
};

/** Pages that are opened from a button or a list, not from the menu. */
const OTHER_PAGES = [
  { path: ROUTES.ORDERS_NEW, label: 'New Order' },
  { path: ROUTES.RECEIPT, label: 'Receipt' },
  { path: ROUTES.PAYMENT, label: 'Payment' },
  { path: ROUTES.TASKS_NEW, label: 'New Task' },
  { path: ROUTES.REPORTS_ORDERS, label: 'Orders Board' },
  { path: ROUTES.POST_PRINTING_CONTROL, label: 'Post Print' },
  { path: '/orderUpdate', label: 'Order' },
  { path: '/updateDelivery', label: 'Delivery' },
  { path: '/customers', label: 'Customer' },
];

/** Where the current page sits, e.g. "Money" and "Ledger". */
export function currentPageTitle(sections, pathname, homeTab) {
  if (pathname === ROUTES.HOME) return { section: 'Home', label: homeTab || 'Home' };
  const current = findCurrentItem(sections, pathname);
  if (current) return { section: current.section.label, label: current.item.label };
  return OTHER_PAGES.find((entry) => pathMatches(pathname, entry.path)) || null;
}

/** The slim bar above the page. The menu itself is in the Sidebar. */
export default function TopNavbar({ onOpenMenu, searchOpen, onSearchChange }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { userName, userGroup, clearAuth } = useAuth();
  const [menuAnchor, setMenuAnchor] = useState(null);
  const dashCtx = useDashboardCustomize();
  const sections = useNavMenu();
  const homeTabs = useHomeTabsBar();
  const quick = useQuickMenu(sections);
  const quickFindEntries = useMemo(() => [
    ...flattenMenu(sections),
    ...quick.actions.map((a) => ({ ...a, trail: 'Quick action' })),
    ...quick.pages.map((p) => ({ ...p, trail: 'More pages' })),
  ].filter((e, i, all) => all.findIndex((x) => x.path === e.path) === i), [sections, quick.actions, quick.pages]);

  useEffect(() => {
    if (!userName) navigate(ROUTES.LOGIN);
  }, [navigate, userName]);

  // Ctrl/⌘+K opens quick-find from anywhere.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onSearchChange(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onSearchChange]);

  const handleBack = () => {
    // React Router stores the current browser-history index in history.state.
    // When the page was opened directly there may be no previous in-app entry;
    // in that case Home is a safe fallback instead of navigating outside the MIS.
    const historyIndex = Number(window.history.state?.idx);
    if (Number.isFinite(historyIndex) && historyIndex > 0) {
      navigate(-1);
      return;
    }
    navigate(ROUTES.HOME, { replace: true });
  };

  const handleLogout = () => {
    clearAuth();
    navigate(ROUTES.ROOT);
  };

  const showBackButton = shouldShowGlobalBack(pathname);
  const page = currentPageTitle(sections, pathname, homeTabs.tabs.find((tab) => tab.id === homeTabs.activeTab)?.label);

  return (
    <AppBar
      position="static"
      color="inherit"
      elevation={0}
      sx={{ flexShrink: 0 }}
    >
      <Toolbar disableGutters sx={{ minHeight: `${NAVBAR_HEIGHT}px !important`, height: NAVBAR_HEIGHT, px: { xs: 1, md: 1.5 }, gap: 0.5 }}>
        {/* Menu button — below md, where the sidebar is a drawer */}
        <IconButton
          aria-label="Open menu"
          onClick={onOpenMenu}
          sx={{ display: { xs: 'inline-flex', md: 'none' }, color: 'text.secondary' }}
        >
          <MenuRoundedIcon />
        </IconButton>

        {/* Global back navigation — every authenticated screen except Home */}
        {showBackButton && (
          <Tooltip title="Back">
            <IconButton
              size="small"
              aria-label="Go back"
              onClick={handleBack}
              sx={(t) => ({
                flexShrink: 0,
                color: 'text.secondary',
                border: `1px solid ${t.palette.divider}`,
                '&:hover': { color: t.palette.primary.main, bgcolor: alpha(t.palette.primary.main, 0.06) },
              })}
            >
              <ArrowBackRoundedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}

        <Box sx={{ flex: 1, minWidth: 0, px: 0.75 }}>
          {page && (
            <>
              {page.section && <Typography noWrap sx={{ fontSize: '0.68rem', color: 'text.secondary', lineHeight: 1.2 }}>{page.section}</Typography>}
              <Typography noWrap sx={{ fontSize: '0.92rem', fontWeight: 700, lineHeight: 1.3 }}>{page.label}</Typography>
            </>
          )}
        </Box>

        <Tooltip title="Search pages">
          <IconButton aria-label="Search pages" onClick={() => onSearchChange(true)} sx={{ display: { md: 'none' }, color: 'text.secondary' }}>
            <SearchRoundedIcon fontSize="small" />
          </IconButton>
        </Tooltip>

        {/* Quick actions & shortcuts (formerly the right sidebar) */}
        <QuickMenu
          actions={quick.actions}
          links={quick.links}
          pages={quick.pages}
          pathname={pathname}
          onNavigate={navigate}
        />

        {/* Attendance — start/end day, next to the user's name */}
        <Box sx={{ display: { xs: 'none', sm: 'flex' }, mx: 0.5 }}>
          <AttendanceStatus />
        </Box>

        {/* User menu */}
        <ButtonBase
          onClick={(e) => setMenuAnchor(e.currentTarget)}
          aria-label="Account menu"
          sx={(t) => ({ gap: 0.75, px: 0.75, py: 0.4, borderRadius: 2, flexShrink: 0, '&:hover': { bgcolor: t.palette.action.hover } })}
        >
          <Avatar
            sx={(t) => ({
              bgcolor: t.palette.primary.main,
              width: 32,
              height: 32,
              fontSize: '0.7rem',
              fontWeight: 800,
              boxShadow: `0 2px 8px ${alpha(t.palette.primary.main, 0.25)}`,
            })}
          >
            {userName ? userName.slice(0, 2).toUpperCase() : 'NA'}
          </Avatar>
          <Box sx={{ display: { xs: 'none', xl: 'block' }, minWidth: 0, textAlign: 'left' }}>
            <Typography noWrap sx={{ fontSize: '0.76rem', fontWeight: 800, lineHeight: 1.2, maxWidth: 120 }}>
              {userName || 'Guest'}
            </Typography>
            <Typography noWrap sx={{ fontSize: '0.64rem', color: 'text.secondary', lineHeight: 1.1 }}>
              {userGroup || 'User'}
            </Typography>
          </Box>
          <KeyboardArrowDownRoundedIcon sx={{ fontSize: 16, color: 'text.disabled', display: { xs: 'none', sm: 'block' } }} />
        </ButtonBase>

        <Menu
          anchorEl={menuAnchor}
          open={Boolean(menuAnchor)}
          onClose={() => setMenuAnchor(null)}
          transformOrigin={{ horizontal: 'right', vertical: 'top' }}
          anchorOrigin={{ horizontal: 'right', vertical: 'bottom' }}
          PaperProps={{
            sx: { borderRadius: 2.5, border: '1px solid', borderColor: 'divider', minWidth: 220, mt: 0.5, boxShadow: '0 12px 32px rgba(15, 23, 42, 0.12)' },
          }}
        >
          <Box sx={{ px: 2, py: 1.25 }}>
            <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>{userName || 'Guest'}</Typography>
            <Typography variant="caption" color="text.secondary">{userGroup || 'Unknown role'}</Typography>
            <Box sx={{ pt: 1 }}>
              <Chip size="small" variant="outlined" color="success" label={`Live · ${LIVE_RELEASE.label}`} sx={{ fontWeight: 800, fontSize: 11 }} />
              {LIVE_RELEASE.sha && (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.35 }}>
                  Build: {LIVE_RELEASE.sha}
                </Typography>
              )}
            </Box>
          </Box>
          <Divider />
          <MenuItem dense onClick={() => { setMenuAnchor(null); navigate(ROUTES.HOME); }}>
            <ListItemIcon><HomeRoundedIcon fontSize="small" /></ListItemIcon> Home
          </MenuItem>
          <MenuItem dense onClick={() => { setMenuAnchor(null); dashCtx?.openCustomize?.(); }}>
            <ListItemIcon><DashboardCustomizeRoundedIcon fontSize="small" /></ListItemIcon> Customize
          </MenuItem>
          <Divider />
          <MenuItem dense onClick={() => { setMenuAnchor(null); handleLogout(); }} sx={{ color: 'error.main' }}>
            <ListItemIcon><LogoutRoundedIcon fontSize="small" sx={{ color: 'error.main' }} /></ListItemIcon> Logout
          </MenuItem>
        </Menu>
      </Toolbar>

      {/* On phones, Home shows its tabs here; on wider screens they are in the sidebar */}
      {homeTabs.isHome && (
        <HomeTabsBar tabs={homeTabs.tabs} activeTab={homeTabs.activeTab} everyWidth={!homeTabs.inSidebar} />
      )}

      <QuickFind open={searchOpen} onClose={() => onSearchChange(false)} entries={quickFindEntries} onNavigate={navigate} />
    </AppBar>
  );
}

TopNavbar.propTypes = {
  onOpenMenu: PropTypes.func.isRequired,
  searchOpen: PropTypes.bool.isRequired,
  onSearchChange: PropTypes.func.isRequired,
};
