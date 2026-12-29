import PropTypes from 'prop-types';
import { useNavigate } from 'react-router-dom';
import { Box, Tab, Tabs } from '@mui/material';
import { homeTabPath } from '../Pages/homeTabs';
import { HOME_TABS_HEIGHT } from '../hooks/useHomeTabsBar';

/**
 * Workflow and the other home tabs, as the second row of the top navbar.
 *
 * From another page a tab opens as a new history entry, so Back returns to
 * that page. Between tabs it replaces, so Back leaves Home in one step.
 */
export default function HomeTabsBar({ tabs, activeTab, isHome }) {
  const navigate = useNavigate();
  const open = (id) => navigate(homeTabPath(id), { replace: isHome });

  return (
    <Box
      sx={{
        // On phones other pages keep the room; the bottom bar leads back here.
        display: { xs: isHome ? 'block' : 'none', md: 'block' },
        borderTop: '1px solid',
        borderColor: 'divider',
        px: { xs: 0.5, md: 1 },
      }}
    >
      <Tabs
        value={activeTab || false}
        aria-label="Home tabs"
        variant="scrollable"
        scrollButtons="auto"
        allowScrollButtonsMobile
        sx={{
          minHeight: HOME_TABS_HEIGHT - 1,
          height: HOME_TABS_HEIGHT - 1,
          '& .MuiTab-root': {
            minHeight: HOME_TABS_HEIGHT - 1,
            minWidth: 0,
            px: 1.25,
            py: 0,
            fontSize: '0.8rem',
            fontWeight: 600,
            textTransform: 'none',
          },
          '& .MuiTab-root.Mui-selected': { fontWeight: 700 },
        }}
      >
        {tabs.map(({ id, label, icon: Icon }) => (
          <Tab
            key={id}
            value={id}
            label={label}
            icon={<Icon sx={{ fontSize: 17 }} />}
            iconPosition="start"
            onClick={() => { if (id !== activeTab) open(id); }}
          />
        ))}
      </Tabs>
    </Box>
  );
}

HomeTabsBar.propTypes = {
  tabs: PropTypes.array.isRequired,
  activeTab: PropTypes.string,
  isHome: PropTypes.bool.isRequired,
};
