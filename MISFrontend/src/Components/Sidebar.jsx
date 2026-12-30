import PropTypes from 'prop-types';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  ButtonBase,
  Collapse,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import ChevronLeftRoundedIcon from '@mui/icons-material/ChevronLeftRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import KeyboardArrowDownRoundedIcon from '@mui/icons-material/KeyboardArrowDownRounded';
import MenuRoundedIcon from '@mui/icons-material/MenuRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import { ROUTES } from '../constants/routes';
import { homeTabPath } from '../Pages/homeTabs';
import { useHomeTabsBar } from '../hooks/useHomeTabsBar';
import { findCurrentItem, useNavMenu } from '../hooks/useNavMenu';
import { NAVBAR_HEIGHT, SECTION_ICONS, groupHeadingSx, kbdSx } from './navStyles';

export const SIDEBAR_WIDTH = 248;
export const SIDEBAR_MINI_WIDTH = 68;

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');

function Brand({ onClick, mini = false }) {
  return (
    <ButtonBase onClick={onClick} aria-label="Go to home" sx={{ borderRadius: 1.5, gap: 1.25, px: 0.5, py: 0.25, flexShrink: 0 }}>
      <Box
        sx={{
          width: 32,
          height: 32,
          borderRadius: 2,
          display: 'grid',
          placeItems: 'center',
          color: 'primary.contrastText',
          bgcolor: 'primary.main',
          fontWeight: 800,
          fontSize: '0.78rem',
        }}
      >
        SK
      </Box>
      {!mini && <Typography noWrap sx={{ fontWeight: 800, fontSize: '0.98rem' }}>SK Digital</Typography>}
    </ButtonBase>
  );
}

Brand.propTypes = { onClick: PropTypes.func.isRequired, mini: PropTypes.bool };

/** One page inside an open section. */
function PageLink({ label, icon, selected, onClick }) {
  const ref = useRef(null);
  // Long sections scroll, so bring the current page into view.
  useEffect(() => { if (selected) ref.current?.scrollIntoView?.({ block: 'nearest' }); }, [selected]);

  return (
    <ListItemButton
      ref={ref}
      selected={selected}
      aria-current={selected ? 'page' : undefined}
      onClick={onClick}
      sx={{ pl: 1.5, py: 0.6, mb: 0.25 }}
    >
      <ListItemIcon sx={{ minWidth: 30, color: selected ? 'primary.main' : 'text.secondary', '& svg': { fontSize: 18 } }}>{icon}</ListItemIcon>
      <ListItemText primary={label} primaryTypographyProps={{ noWrap: true, fontSize: '0.82rem', fontWeight: selected ? 700 : 500 }} />
    </ListItemButton>
  );
}

PageLink.propTypes = {
  label: PropTypes.string.isRequired,
  icon: PropTypes.node,
  selected: PropTypes.bool,
  onClick: PropTypes.func.isRequired,
};

/** Under Home: Workflow and Dashboard, then the other home tabs, Approvals and the chats. */
function HomeLinks({ homeTabs, items, currentPath, onNavigate }) {
  const first = ['workflow', 'dashboard'];
  const top = first.map((id) => homeTabs.tabs.find((tab) => tab.id === id)).filter(Boolean);
  const rest = homeTabs.tabs.filter((tab) => !first.includes(tab.id));
  const pages = items.filter((item) => item.path !== ROUTES.HOME);
  const tabLink = ({ id, label, icon: Icon }) => (
    <PageLink
      key={id}
      label={label}
      icon={<Icon />}
      selected={homeTabs.activeTab === id}
      // Between home tabs replace, so Back leaves Home in one step.
      onClick={() => onNavigate(homeTabPath(id), { replace: homeTabs.isHome })}
    />
  );

  return (
    <>
      {top.map(tabLink)}
      {rest.length + pages.length > 0 && <Typography sx={{ ...groupHeadingSx, px: 1.5 }}>Reports</Typography>}
      {rest.map(tabLink)}
      {pages.map((item) => (
        <PageLink key={item.path} label={item.label} icon={item.icon} selected={currentPath === item.path} onClick={() => onNavigate(item.path)} />
      ))}
    </>
  );
}

HomeLinks.propTypes = {
  homeTabs: PropTypes.shape({ tabs: PropTypes.array.isRequired, activeTab: PropTypes.string, isHome: PropTypes.bool }).isRequired,
  items: PropTypes.array.isRequired,
  currentPath: PropTypes.string,
  onNavigate: PropTypes.func.isRequired,
};

/** The whole menu: headings that open in place, with the home tabs under Home. */
function SidebarMenu({ mini = false, onNavigate, onExpand }) {
  const { pathname } = useLocation();
  const sections = useNavMenu();
  const homeTabs = useHomeTabsBar();
  const match = findCurrentItem(sections, pathname);
  const current = match?.section.section ?? null;
  const [expanded, setExpanded] = useState(current);

  // Moving to a page opens the heading it belongs to.
  useEffect(() => { if (current) setExpanded(current); }, [current]);

  return (
    <List component="nav" aria-label="Main" sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', px: 1.25, py: 0.5 }}>
      {sections.map((section) => {
        const active = section.section === current;
        const isOpen = !mini && expanded === section.section;
        const toggle = () => {
          if (mini) {
            setExpanded(section.section);
            if (section.directPath) onNavigate(section.directPath);
            else onExpand();
            return;
          }
          if (section.directPath && pathname !== section.directPath) onNavigate(section.directPath);
          else setExpanded(isOpen ? null : section.section);
        };

        return (
          <Box key={section.section} sx={{ mb: 0.25 }}>
            <Tooltip title={mini ? section.label : ''} placement="right">
              <ListItemButton
                aria-label={section.label}
                aria-expanded={mini ? undefined : isOpen}
                selected={mini && active}
                onClick={toggle}
                sx={{ minHeight: 42, justifyContent: mini ? 'center' : 'flex-start', px: 1.25 }}
              >
                <ListItemIcon sx={{ minWidth: mini ? 0 : 34, color: active ? 'primary.main' : 'text.secondary' }}>
                  {SECTION_ICONS[section.section]}
                </ListItemIcon>
                {!mini && (
                  <>
                    <ListItemText
                      primary={section.label}
                      primaryTypographyProps={{ noWrap: true, fontWeight: active ? 700 : 600, fontSize: '0.88rem', color: active ? 'primary.main' : 'text.primary' }}
                    />
                    <KeyboardArrowDownRoundedIcon
                      sx={{ fontSize: 18, color: 'text.disabled', transition: 'transform 0.15s', transform: isOpen ? 'rotate(180deg)' : 'none' }}
                    />
                  </>
                )}
              </ListItemButton>
            </Tooltip>
            <Collapse in={isOpen} timeout="auto" unmountOnExit>
              <Box sx={{ ml: 2.5, pl: 0.75, py: 0.5, borderLeft: '1px solid', borderColor: 'divider' }}>
                {section.section === 'home' && <HomeLinks homeTabs={homeTabs} items={section.items} currentPath={match?.item.path} onNavigate={onNavigate} />}
                {section.section !== 'home' && section.groups.map((group) => (
                  <Box key={group.label}>
                    {section.showGroups && section.groups.length > 1 && <Typography sx={{ ...groupHeadingSx, px: 1.5 }}>{group.label}</Typography>}
                    {group.items.map((item) => (
                      <PageLink
                        key={item.path}
                        label={item.label}
                        icon={item.icon}
                        selected={match?.item.path === item.path}
                        onClick={() => onNavigate(item.path)}
                      />
                    ))}
                  </Box>
                ))}
              </Box>
            </Collapse>
          </Box>
        );
      })}
    </List>
  );
}

SidebarMenu.propTypes = {
  mini: PropTypes.bool,
  onNavigate: PropTypes.func.isRequired,
  onExpand: PropTypes.func,
};

/**
 * The application's menu, on the left.
 *
 * From `md` up it is part of the page and folds to a rail of icons. Below that
 * it is a drawer, opened from the top bar.
 */
export default function Sidebar({ mini, onMiniChange, mobileOpen, onMobileClose, onSearch }) {
  const navigate = useNavigate();
  const goMobile = (path, options) => { onMobileClose(); navigate(path, options); };

  return (
    <>
      <Drawer
        variant="permanent"
        sx={{ display: { xs: 'none', md: 'block' }, flexShrink: 0 }}
        PaperProps={{
          sx: (t) => ({
            // In the page's own flow, so full-screen forms and popups cover it.
            position: 'relative',
            zIndex: 'auto',
            height: '100dvh',
            width: mini ? SIDEBAR_MINI_WIDTH : SIDEBAR_WIDTH,
            overflow: 'hidden',
            transition: t.transitions.create('width', { duration: t.transitions.duration.shorter }),
          }),
        }}
      >
        <Stack direction="row" alignItems="center" justifyContent={mini ? 'center' : 'space-between'} sx={{ height: NAVBAR_HEIGHT, flexShrink: 0, px: mini ? 0 : 1.5 }}>
          <Brand mini={mini} onClick={() => navigate(ROUTES.HOME)} />
          {!mini && (
            <Tooltip title="Collapse menu">
              <IconButton size="small" aria-label="Collapse menu" onClick={() => onMiniChange(true)}><ChevronLeftRoundedIcon fontSize="small" /></IconButton>
            </Tooltip>
          )}
        </Stack>
        {mini ? (
          <Stack alignItems="center" spacing={0.5} sx={{ pb: 0.5 }}>
            <Tooltip title="Expand menu" placement="right">
              <IconButton size="small" aria-label="Expand menu" onClick={() => onMiniChange(false)}><MenuRoundedIcon fontSize="small" /></IconButton>
            </Tooltip>
            <Tooltip title="Search pages" placement="right">
              <IconButton size="small" aria-label="Search pages" onClick={onSearch}><SearchRoundedIcon fontSize="small" /></IconButton>
            </Tooltip>
          </Stack>
        ) : (
          <SearchButton onClick={onSearch} showKeys />
        )}
        <SidebarMenu mini={mini} onNavigate={navigate} onExpand={() => onMiniChange(false)} />
      </Drawer>

      <Drawer
        anchor="left"
        open={mobileOpen}
        onClose={onMobileClose}
        sx={{ display: { md: 'none' } }}
        PaperProps={{ sx: { width: 300, maxWidth: '86vw' } }}
      >
        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ px: 1.5, height: NAVBAR_HEIGHT, flexShrink: 0 }}>
          <Brand onClick={() => goMobile(ROUTES.HOME)} />
          <IconButton size="small" aria-label="Close menu" onClick={onMobileClose}><CloseRoundedIcon fontSize="small" /></IconButton>
        </Stack>
        <SearchButton onClick={() => { onMobileClose(); onSearch(); }} />
        <SidebarMenu onNavigate={goMobile} />
      </Drawer>
    </>
  );
}

Sidebar.propTypes = {
  mini: PropTypes.bool.isRequired,
  onMiniChange: PropTypes.func.isRequired,
  mobileOpen: PropTypes.bool.isRequired,
  onMobileClose: PropTypes.func.isRequired,
  onSearch: PropTypes.func.isRequired,
};

function SearchButton({ onClick, showKeys = false }) {
  return (
    <Box sx={{ px: 1.25, pb: 1, flexShrink: 0 }}>
      <Button
        fullWidth
        color="inherit"
        startIcon={<SearchRoundedIcon />}
        onClick={onClick}
        sx={{ justifyContent: 'flex-start', px: 1.25, fontWeight: 500, color: 'text.secondary', bgcolor: 'background.default' }}
      >
        <Box component="span" sx={{ flex: 1, textAlign: 'left' }}>Search pages…</Box>
        {showKeys && <Box component="kbd" sx={kbdSx}>{isMac ? '⌘K' : 'Ctrl K'}</Box>}
      </Button>
    </Box>
  );
}

SearchButton.propTypes = { onClick: PropTypes.func.isRequired, showKeys: PropTypes.bool };
