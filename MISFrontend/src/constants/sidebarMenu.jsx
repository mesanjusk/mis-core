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
import MenuBookRoundedIcon from '@mui/icons-material/MenuBookRounded';
import UploadFileRoundedIcon from '@mui/icons-material/UploadFileRounded';
import AccountBalanceRoundedIcon from '@mui/icons-material/AccountBalanceRounded';
import AdminPanelSettingsRoundedIcon from '@mui/icons-material/AdminPanelSettingsRounded';
import FolderOpenRoundedIcon from '@mui/icons-material/FolderOpenRounded';
import CalculateRoundedIcon from '@mui/icons-material/CalculateRounded';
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
 */
export const SIDEBAR_GROUPS = [
  {
    label: 'Overview',
    items: [
      { label: 'Dashboard', path: ROUTES.HOME, icon: <DashboardRoundedIcon fontSize="small" />, roles: ['all'], section: 'home' },
    ],
  },
  {
    label: 'Attendance Report',
    items: [
      { label: 'Attendance Report', path: ROUTES.ATTENDANCE_REPORT, icon: <EventAvailableRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'admin' },
      { label: 'Users Report', path: ROUTES.REPORTS_USERS, icon: <AnalyticsRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'admin' },
      { label: 'Team & Partners Report', path: ROUTES.REPORTS_TEAM, icon: <GroupRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'admin' },
    ],
  },
  {
    label: 'Orders Reports',
    items: [
      { label: 'Purchase Orders', path: ROUTES.PURCHASE_ORDERS, icon: <RequestQuoteRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'production' },
      { label: 'Post-Print Jobs', path: ROUTES.POST_PRINTING_JOBS, icon: <StorefrontRoundedIcon fontSize="small" />, roles: OFFICE_ROLES, section: 'production' },
      { label: 'Vendors / Freelancers', path: ROUTES.VENDORS, icon: <StorefrontRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'production' },
      { label: 'Deliveries', path: ROUTES.REPORTS_DELIVERY, icon: <LocalShippingRoundedIcon fontSize="small" />, roles: ['Admin', 'Owner', 'OfficeStaff'], section: 'orders' },
      { label: 'Invoices', path: ROUTES.INVOICES_LIST, icon: <ReceiptLongRoundedIcon fontSize="small" />, roles: ['Admin', 'Owner', 'OfficeStaff', 'Accounts'], section: 'orders' },
      { label: 'Bills Report', path: ROUTES.REPORTS_BILLS, icon: <AnalyticsRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES, section: 'money' },
    ],
  },
  {
    label: 'Accounts & UPI',
    items: [
      { label: 'Opening Balance', path: ROUTES.OPENING_BALANCE, icon: <AccountBalanceRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES, section: 'money' },
      { label: 'OB Upload (CSV)', path: ROUTES.OPENING_BALANCE_UPLOAD, icon: <UploadFileRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES, section: 'money' },
      { label: 'Day Book', path: ROUTES.DAY_BOOK, icon: <MenuBookRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES, section: 'money' },
      { label: 'Bank Reconciliation', path: ROUTES.BANK_RECONCILIATION, icon: <AccountBalanceRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES, section: 'money' },
    ],
  },
  {
    label: 'Account Reports',
    items: [
      { label: 'UPI Payment', path: ROUTES.UPI_PAYMENT, icon: <QrCodeScannerRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES, section: 'money' },
      { label: 'Record Expense', path: ROUTES.ADD_PAYABLE, icon: <PaymentsRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES, section: 'money' },
      { label: 'Record Income', path: ROUTES.ADD_RECEIVABLE, icon: <PaymentsRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES, section: 'money' },
      { label: 'Trial Balance', path: ROUTES.TRIAL_BALANCE, icon: <AnalyticsRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES, section: 'money' },
      { label: 'Ledger', path: ROUTES.LEDGER, icon: <MenuBookRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES, section: 'money' },
    ],
  },
  {
    label: 'Collection Reports',
    items: [
      { label: 'Aging Report', path: ROUTES.AGING_REPORT, icon: <AnalyticsRoundedIcon fontSize="small" />, roles: ACCOUNT_ROLES, section: 'money' },
    ],
  },
  {
    label: 'Dashboard Reports',
    items: [
      // Profit and the item/order/vendor/employee splits, under Admin in the
      // sidebar. Margins and per-person figures, so Admin and Owner only;
      // the page checks again for itself and the API enforces it regardless.
      { label: 'Business Reports', path: ROUTES.REPORTS_BUSINESS, icon: <InsightsRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'admin' },
      { label: 'Customers Report', path: ROUTES.REPORTS_CUSTOMERS, icon: <AnalyticsRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'orders' },
      { label: 'Items Report', path: ROUTES.REPORTS_ITEMS, icon: <AnalyticsRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'production' },
      // Photos, designs, add-ons and website details are part of the item (Add Item, Items Report).
      { label: 'Rate Card Master', path: ROUTES.RATE_CARD_MASTER, icon: <CalculateRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'production' },
      { label: 'Excel Upload', path: ROUTES.EXCEL_UPLOAD, icon: <UploadFileRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'admin' },
    ],
  },
  {
    label: 'WhatsApp',
    items: [
      { label: 'WhatsApp Cloud', path: ROUTES.WHATSAPP, icon: <ChatRoundedIcon fontSize="small" />, roles: ['all'], section: 'communicate' },
    ],
  },
  {
    label: 'Admin',
    items: [
      { label: 'Master Lists', path: ROUTES.MASTER_LISTS, icon: <Inventory2RoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'admin' },
      { label: 'Business Profile', path: ROUTES.ADMIN_BUSINESS_PROFILE, icon: <StorefrontRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'admin' },
      { label: 'Network Files', path: ROUTES.ADMIN_NETWORK_FILES, icon: <FolderOpenRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'admin' },
      // Not gated on the gmail module: this is where Gmail gets connected.
      { label: 'Gmail Accounts', path: ROUTES.GMAIL_ACCOUNTS, icon: <AlternateEmailRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'admin' },
      { label: 'WhatsApp API', path: ROUTES.ADMIN_API, icon: <LinkRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'admin' },
      { label: 'Approvals', path: ROUTES.APPROVALS, icon: <AdminPanelSettingsRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'admin' },
      { label: 'Test and go live', path: ROUTES.GO_LIVE, icon: <StorefrontRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'admin' },
      { label: 'User Permissions', path: ROUTES.ADMIN_USER_PERMISSIONS, icon: <AdminPanelSettingsRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'admin' },
      { label: 'Group Permissions', path: ROUTES.ADMIN_GROUP_PERMISSIONS, icon: <AdminPanelSettingsRoundedIcon fontSize="small" />, roles: ADMIN_ROLES, section: 'admin' },
    ],
  },
];

/**
 * The primary navigation: six headings, over the same groups and routes.
 *
 * This is a regrouping of menu entries, not a change to what any of them does.
 * Every `section` above points at one of these; no route moved, no component
 * changed, and every old URL still resolves.
 *
 * Why sections rather than renamed groups: a group's `label` is a permission
 * key. `permissions.sidebarGroups` stores an allowlist of these labels per
 * user, and Admin → User Permissions writes them. Renaming a group would
 * silently invalidate every stored allowlist and change what people can see.
 * So the group labels stay exactly as they were — they now render as
 * sub-headings inside a heading — and `section` is additive metadata.
 *
 * `legacy` carries the dropdown names this heading replaces, so a user who had
 * hidden "Accounts" still has "Money" hidden rather than having their
 * preference silently reset.
 */
export const PRIMARY_NAV = [
  {
    label: 'Home',
    section: 'home',
    // A direct link, not a dropdown: there is one destination behind it.
    directPath: ROUTES.HOME,
    legacy: [],
  },
  {
    label: 'Orders',
    section: 'orders',
    legacy: ['Orders'],
  },
  {
    label: 'Production',
    section: 'production',
    legacy: [],
  },
  {
    label: 'Money',
    section: 'money',
    legacy: ['Accounts'],
  },
  {
    label: 'Communicate',
    section: 'communicate',
    legacy: ['WhatsApp', 'Social', 'Call Logs'],
  },
  {
    label: 'Admin',
    section: 'admin',
    legacy: ['Admin', 'Reports', 'Operations'],
  },
];

/** Every menu item carrying a given section, with its group label attached. */
export const itemsForSection = (section) =>
  SIDEBAR_GROUPS.flatMap((group) =>
    group.items
      .filter((item) => item.section === section)
      .map((item) => ({ ...item, groupLabel: group.label }))
  );