import DashboardRoundedIcon from '@mui/icons-material/DashboardRounded';
import EventAvailableRoundedIcon from '@mui/icons-material/EventAvailableRounded';
import Inventory2RoundedIcon from '@mui/icons-material/Inventory2Rounded';
import GroupRoundedIcon from '@mui/icons-material/GroupRounded';
import RequestQuoteRoundedIcon from '@mui/icons-material/RequestQuoteRounded';
import ReceiptLongRoundedIcon from '@mui/icons-material/ReceiptLongRounded';
import PaymentsRoundedIcon from '@mui/icons-material/PaymentsRounded';
import StorefrontRoundedIcon from '@mui/icons-material/StorefrontRounded';
import AnalyticsRoundedIcon from '@mui/icons-material/AnalyticsRounded';
import ChatRoundedIcon from '@mui/icons-material/ChatRounded';
import LocalShippingRoundedIcon from '@mui/icons-material/LocalShippingRounded';
import QrCodeScannerRoundedIcon from '@mui/icons-material/QrCodeScannerRounded';
import AccountTreeRoundedIcon from '@mui/icons-material/AccountTreeRounded';
import MenuBookRoundedIcon from '@mui/icons-material/MenuBookRounded';
import UploadFileRoundedIcon from '@mui/icons-material/UploadFileRounded';
import AccountBalanceRoundedIcon from '@mui/icons-material/AccountBalanceRounded';
import AdminPanelSettingsRoundedIcon from '@mui/icons-material/AdminPanelSettingsRounded';
import FolderOpenRoundedIcon from '@mui/icons-material/FolderOpenRounded';
import CalculateRoundedIcon from '@mui/icons-material/CalculateRounded';
import ChecklistRoundedIcon from '@mui/icons-material/ChecklistRounded';
import PendingActionsRoundedIcon from '@mui/icons-material/PendingActionsRounded';
import ComputerRoundedIcon from '@mui/icons-material/ComputerRounded';
import LinkRoundedIcon from '@mui/icons-material/LinkRounded';
import InsightsRoundedIcon from '@mui/icons-material/InsightsRounded';
import AlternateEmailRoundedIcon from '@mui/icons-material/AlternateEmailRounded';
import { ROUTES } from './routes';
// The audiences live in constants/roles so the route guards can name the same
// sets these menu entries name — a link hidden here and a URL typed into the
// address bar now reach the same decision.
import { ACCOUNT_ROLES, ADMIN_ROLES, OFFICE_ROLES } from './roles';

/**
 * Each page has one entry. The home tabs are listed under Home by the sidebar;
 * add forms open from their report, and the groups, ledger accounts and
 * payment modes from Master Lists.
 *
 * The group labels are permission keys: `permissions.sidebarGroups` stores a
 * list of them per user (Advance → User Permissions). Renaming one, or moving a
 * page to another group, changes what people can see. Where a page shows in the
 * sidebar is set in PRIMARY_NAV below, and changes nobody's access.
 */
export const SIDEBAR_GROUPS = [
  {
    label: 'Overview',
    items: [
      { label: 'Dashboard', path: ROUTES.HOME, icon: <DashboardRoundedIcon fontSize="small" />, roles: ['all'] },
    ],
  },
  {
    label: 'Attendance Report',
    items: [
      { label: 'Attendance Report', path: ROUTES.ATTENDANCE_REPORT, icon: <EventAvailableRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'Office PCs', path: ROUTES.OFFICE_PCS, icon: <ComputerRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'Daily Tasks', path: ROUTES.DAILY_TASKS, icon: <ChecklistRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'Pending Reasons', path: ROUTES.PENDING_REASONS, icon: <PendingActionsRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'Attendance QR', path: ROUTES.ATTENDANCE_QR, icon: <QrCodeScannerRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'Users Report', path: ROUTES.REPORTS_USERS, icon: <AnalyticsRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'Team & Partners Report', path: ROUTES.REPORTS_TEAM, icon: <GroupRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
    ],
  },
  {
    label: 'Orders Reports',
    items: [
      { label: 'Purchase Orders', path: ROUTES.PURCHASE_ORDERS, icon: <RequestQuoteRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'Post-Print Jobs', path: ROUTES.POST_PRINTING_JOBS, icon: <StorefrontRoundedIcon fontSize="small" />, roles: OFFICE_ROLES },
      { label: 'Vendors / Freelancers', path: ROUTES.VENDORS, icon: <StorefrontRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'Deliveries', path: ROUTES.REPORTS_DELIVERY, icon: <LocalShippingRoundedIcon fontSize="small" />, roles: ['Admin', 'Owner', 'OfficeStaff'] },
      { label: 'Invoices', path: ROUTES.INVOICES_LIST, icon: <ReceiptLongRoundedIcon fontSize="small" />, roles: ['Admin', 'Owner', 'OfficeStaff', 'Accounts'] },
      { label: 'Bills Report', path: ROUTES.REPORTS_BILLS, icon: <AnalyticsRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES },
    ],
  },
  {
    label: 'Accounts & UPI',
    items: [
      { label: 'Ledger Groups', path: ROUTES.LEDGER_GROUPS, icon: <AccountTreeRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES },
      { label: 'Opening Balance', path: ROUTES.OPENING_BALANCE, icon: <AccountBalanceRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES },
      { label: 'OB Upload (CSV)', path: ROUTES.OPENING_BALANCE_UPLOAD, icon: <UploadFileRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES },
      { label: 'Day Book', path: ROUTES.DAY_BOOK, icon: <MenuBookRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES },
      { label: 'Bank Reconciliation', path: ROUTES.BANK_RECONCILIATION, icon: <AccountBalanceRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES },
    ],
  },
  {
    label: 'Account Reports',
    items: [
      { label: 'UPI Payment', path: ROUTES.UPI_PAYMENT, icon: <QrCodeScannerRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES },
      { label: 'Record Expense', path: ROUTES.ADD_PAYABLE, icon: <PaymentsRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES },
      { label: 'Record Income', path: ROUTES.ADD_RECEIVABLE, icon: <PaymentsRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES },
      { label: 'Trial Balance', path: ROUTES.TRIAL_BALANCE, icon: <AnalyticsRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES },
      { label: 'Ledger', path: ROUTES.LEDGER, icon: <MenuBookRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES },
    ],
  },
  {
    label: 'Collection Reports',
    items: [
      { label: 'Aging Report', path: ROUTES.AGING_REPORT, icon: <AnalyticsRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES },
    ],
  },
  {
    label: 'Dashboard Reports',
    items: [
      // Profit and the item/order/vendor/employee splits.
      // Margins and per-person figures, so Admin and Owner only;
      // the page checks again for itself and the API enforces it regardless.
      { label: 'Business Reports', path: ROUTES.REPORTS_BUSINESS, icon: <InsightsRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'Customers Report', path: ROUTES.REPORTS_CUSTOMERS, icon: <AnalyticsRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'Items Report', path: ROUTES.REPORTS_ITEMS, icon: <AnalyticsRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      // Photos, designs, add-ons and website details are part of the item (Add Item, Items Report).
      { label: 'Rate Card Master', path: ROUTES.RATE_CARD_MASTER, icon: <CalculateRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'Excel Upload', path: ROUTES.EXCEL_UPLOAD, icon: <UploadFileRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
    ],
  },
  {
    label: 'WhatsApp',
    items: [
      { label: 'WhatsApp Cloud', path: ROUTES.WHATSAPP, icon: <ChatRoundedIcon fontSize="small" />, roles: ['all'] },
    ],
  },
  {
    label: 'Admin',
    items: [
      { label: 'Master Lists', path: ROUTES.MASTER_LISTS, icon: <Inventory2RoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'Business Profile', path: ROUTES.ADMIN_BUSINESS_PROFILE, icon: <StorefrontRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'Network Files', path: ROUTES.ADMIN_NETWORK_FILES, icon: <FolderOpenRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      // Not gated on the gmail module: this is where Gmail gets connected.
      { label: 'Gmail Accounts', path: ROUTES.GMAIL_ACCOUNTS, icon: <AlternateEmailRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'WhatsApp API', path: ROUTES.ADMIN_API, icon: <LinkRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'Approvals', path: ROUTES.APPROVALS, icon: <AdminPanelSettingsRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'Test and go live', path: ROUTES.GO_LIVE, icon: <StorefrontRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'Google Drive sync', path: ROUTES.DRIVE_SYNC, icon: <FolderOpenRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'User Permissions', path: ROUTES.ADMIN_USER_PERMISSIONS, icon: <AdminPanelSettingsRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
      { label: 'Group Permissions', path: ROUTES.ADMIN_GROUP_PERMISSIONS, icon: <AdminPanelSettingsRoundedIcon fontSize="small" />, roles: ADMIN_ROLES },
    ],
  },
];

/**
 * The sidebar: its headings, and the pages under each in the order shown.
 *
 * `showGroups` prints the group labels as small headings, for a long list.
 */
export const PRIMARY_NAV = [
  {
    label: 'Home',
    section: 'home',
    // Opens Home itself; the sidebar lists the home tabs before these pages.
    directPath: ROUTES.HOME,
    pages: [ROUTES.HOME, ROUTES.APPROVALS, ROUTES.WHATSAPP],
  },
  {
    label: 'Reports',
    section: 'reports',
    showGroups: true,
    pages: [
      ROUTES.ATTENDANCE_REPORT, ROUTES.REPORTS_USERS, ROUTES.REPORTS_TEAM,
      ROUTES.PURCHASE_ORDERS, ROUTES.POST_PRINTING_JOBS, ROUTES.REPORTS_DELIVERY, ROUTES.INVOICES_LIST, ROUTES.REPORTS_BILLS,
      ROUTES.DAY_BOOK, ROUTES.BANK_RECONCILIATION,
      ROUTES.UPI_PAYMENT, ROUTES.ADD_PAYABLE, ROUTES.ADD_RECEIVABLE, ROUTES.TRIAL_BALANCE, ROUTES.LEDGER,
      ROUTES.AGING_REPORT,
      ROUTES.REPORTS_BUSINESS, ROUTES.REPORTS_CUSTOMERS, ROUTES.REPORTS_ITEMS,
    ],
  },
  {
    label: 'Master',
    section: 'master',
    pages: [ROUTES.MASTER_LISTS, ROUTES.RATE_CARD_MASTER, ROUTES.VENDORS, ROUTES.LEDGER_GROUPS, ROUTES.OPENING_BALANCE, ROUTES.OPENING_BALANCE_UPLOAD],
  },
  {
    label: 'Advance',
    section: 'advance',
    pages: [ROUTES.ADMIN_API, ROUTES.GMAIL_ACCOUNTS, ROUTES.ADMIN_NETWORK_FILES, ROUTES.ADMIN_USER_PERMISSIONS, ROUTES.EXCEL_UPLOAD],
  },
  {
    label: 'Admin',
    section: 'admin',
    pages: [ROUTES.ADMIN_BUSINESS_PROFILE, ROUTES.OFFICE_PCS, ROUTES.DAILY_TASKS, ROUTES.PENDING_REASONS, ROUTES.ATTENDANCE_QR, ROUTES.GO_LIVE, ROUTES.DRIVE_SYNC, ROUTES.ADMIN_GROUP_PERMISSIONS],
  },
];

/**
 * Headings the sidebar had before, with the pages under them. Someone may have
 * hidden one of these; its pages stay hidden until it is switched on again.
 */
export const OLD_HEADINGS = (() => {
  const orders = [ROUTES.REPORTS_DELIVERY, ROUTES.INVOICES_LIST, ROUTES.REPORTS_CUSTOMERS];
  const money = [
    ROUTES.REPORTS_BILLS, ROUTES.OPENING_BALANCE, ROUTES.OPENING_BALANCE_UPLOAD, ROUTES.DAY_BOOK, ROUTES.BANK_RECONCILIATION,
    ROUTES.UPI_PAYMENT, ROUTES.ADD_PAYABLE, ROUTES.ADD_RECEIVABLE, ROUTES.TRIAL_BALANCE, ROUTES.LEDGER, ROUTES.AGING_REPORT,
  ];
  const production = [ROUTES.PURCHASE_ORDERS, ROUTES.POST_PRINTING_JOBS, ROUTES.VENDORS, ROUTES.REPORTS_ITEMS, ROUTES.RATE_CARD_MASTER];
  return { Orders: orders, Production: production, Money: money, Accounts: money, Communicate: [ROUTES.WHATSAPP], WhatsApp: [ROUTES.WHATSAPP] };
})();

/** The headings a person can switch on or off: today's, and any older one still hidden. */
export const headingChoices = (hidden = []) => [
  ...PRIMARY_NAV.map((entry) => entry.label),
  ...Object.keys(OLD_HEADINGS).filter((label) => hidden.includes(label)),
];

const ALL_ITEMS = SIDEBAR_GROUPS.flatMap((group) => group.items.map((item) => ({ ...item, groupLabel: group.label })));

/** The menu entry of a page, with its group label attached. */
export const itemForPath = (path) => ALL_ITEMS.find((item) => item.path === path);

/** Every menu item under a heading, in the order shown. */
export const itemsForSection = (section) =>
  (PRIMARY_NAV.find((entry) => entry.section === section)?.pages || []).map(itemForPath);
