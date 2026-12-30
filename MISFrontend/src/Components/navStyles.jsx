import HomeRoundedIcon from '@mui/icons-material/HomeRounded';
import AssignmentRoundedIcon from '@mui/icons-material/AssignmentRounded';
import ReceiptLongRoundedIcon from '@mui/icons-material/ReceiptLongRounded';
import PrecisionManufacturingRoundedIcon from '@mui/icons-material/PrecisionManufacturingRounded';
import PaymentsRoundedIcon from '@mui/icons-material/PaymentsRounded';
import ForumRoundedIcon from '@mui/icons-material/ForumRounded';
import AdminPanelSettingsRoundedIcon from '@mui/icons-material/AdminPanelSettingsRounded';

/** Shared by the sidebar and the top bar. */
export const NAVBAR_HEIGHT = 56;

export const SECTION_ICONS = {
  home: <HomeRoundedIcon fontSize="small" />,
  'my-work': <AssignmentRoundedIcon fontSize="small" />,
  orders: <ReceiptLongRoundedIcon fontSize="small" />,
  production: <PrecisionManufacturingRoundedIcon fontSize="small" />,
  money: <PaymentsRoundedIcon fontSize="small" />,
  communicate: <ForumRoundedIcon fontSize="small" />,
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
