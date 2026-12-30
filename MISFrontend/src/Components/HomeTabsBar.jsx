import PropTypes from 'prop-types';
import { useNavigate } from 'react-router-dom';
import { Box, Tab, Tabs } from '@mui/material';
import { homeTabPath } from '../Pages/homeTabs';
import { HOME_TABS_HEIGHT } from '../hooks/useHomeTabsBar';

/**
 * Workflow and the other home tabs, as a row under the top bar on phones.
 * Wider screens have them in the sidebar, under Home; `everyWidth` is for
 * someone who hid Home from the menu and would otherwise have no tabs.
 *
 * A tab replaces the history entry, so Back leaves Home in one step.
 */
export default function HomeTabsBar({ tabs, activeTab, everyWidth = false }) {
  const navigate = useNavigate();
  const open = (id) => navigate(homeTabPath(id), { replace: true });

  return (
    <Box
      sx={{
        display: { md: everyWidth ? 'block' : 'none' },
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
  everyWidth: PropTypes.bool,
};
