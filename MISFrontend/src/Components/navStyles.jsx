import HomeRoundedIcon from '@mui/icons-material/HomeRounded';
import SummarizeRoundedIcon from '@mui/icons-material/SummarizeRounded';
import Inventory2RoundedIcon from '@mui/icons-material/Inventory2Rounded';
import TuneRoundedIcon from '@mui/icons-material/TuneRounded';
import AdminPanelSettingsRoundedIcon from '@mui/icons-material/AdminPanelSettingsRounded';

/** Shared by the sidebar and the top bar. */
export const NAVBAR_HEIGHT = 56;

export const SECTION_ICONS = {
  home: <HomeRoundedIcon fontSize="small" />,
  reports: <SummarizeRoundedIcon fontSize="small" />,
  master: <Inventory2RoundedIcon fontSize="small" />,
  advance: <TuneRoundedIcon fontSize="small" />,
  admin: <AdminPanelSettingsRoundedIcon fontSize="small" />,
};

export const kbdSx = {
  fontFamily: 'inherit',
  fontSize: '0.66rem',
  fontWeight: 700,
  px: 0.6,
  py: 0.1,
  borderRadius: 0.75,
  border: '1px solid',
  borderColor: 'divider',
  color: 'text.disabled',
  whiteSpace: 'nowrap',
};

export const groupHeadingSx = {
  fontSize: '0.62rem',
  fontWeight: 800,
  color: 'text.disabled',
  textTransform: 'uppercase',
  letterSpacing: 0.9,
  px: 2,
  pt: 1,
  pb: 0.4,
};
