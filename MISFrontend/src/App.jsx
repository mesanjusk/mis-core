import { BrowserRouter as Router, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { lazy, Suspense, useEffect } from 'react';
import { Box, CircularProgress, Stack, Typography } from '@mui/material';
import './apiClient.js';
import Layout from './Pages/Layout';
import MovedTo from './Components/MovedTo';
import ErrorBoundary from './Components/ErrorBoundary';
import { initVersionChecker } from './utils/versionChecker';
import { ToastContainer } from './Components';
import { ROUTES } from './constants/routes';
import { homeTabPath, MY_TASKS_PATH } from './Pages/homeTabPath';
import {
  RequireAccounts,
  RequireAdmin,
  RequireAuth,
  RequireRoles,
} from './Components/routeGuards';
import { ACCOUNT_ROLES, NAV_ROLES, OFFICE_ROLES } from './constants/roles';

const EMAIL_ROLES = [...ACCOUNT_ROLES.filter((role) => role !== NAV_ROLES.ACCOUNTS), NAV_ROLES.OFFICE_STAFF];

// Old addresses, in bookmarks and sent links, and where each page is now.
const MOVED_PAGES = [
  ['/attendance', homeTabPath('attendance')],
  ['/tasks/my', MY_TASKS_PATH],
  ['/allOrdersList', homeTabPath('orders')],
  ['/website-orders', `${homeTabPath('orders')}&view=website`],
  ['/website-designs', ROUTES.REPORTS_ITEMS],
  ['/reports/orders', homeTabPath('workflow')],
  ['/reports/outstanding', homeTabPath('outstanding')],
  ['/rate-calculator', homeTabPath('rateCalculator')],
  ['/accounts/followups', homeTabPath('paymentFollowup')],
  ['/post-printing', ROUTES.POST_PRINTING_JOBS],
  ['/addUsergroup', ROUTES.USER_GROUPS],
  ['/addCustomergroup', ROUTES.CUSTOMER_GROUPS],
  ['/addItemgroup', ROUTES.ITEM_GROUPS],
  ['/addTaskgroup', ROUTES.TASK_GROUPS],
  ['/addPayment', ROUTES.PAYMENT_MODES],
  ['/paymentReport', ROUTES.PAYMENT_MODES],
];

const Login = lazy(() => import('./Pages/login'));
const Closed = lazy(() => import('./Pages/Closed'));
const OfficePcs = lazy(() => import('./Pages/OfficePcs'));
const DailyTasks = lazy(() => import('./Pages/DailyTasks'));
const LoginLink = lazy(() => import('./Pages/LoginLink'));
const Dashboard = lazy(() => import('./Pages/home'));
const MobileWorkflow = lazy(() => import('./Components/dashboard/WorkflowWidget'));
const AttendanceReport = lazy(() => import('./Pages/AttendanceReport'));
const AttendanceQr = lazy(() => import('./Pages/AttendanceQr'));
const AttendanceScan = lazy(() => import('./Pages/AttendanceScan'));
const AddUsertask = lazy(() => import('./Pages/addUsertask'));
const AddCustomer = lazy(() => import('./Pages/addCustomer'));
const AddUser = lazy(() => import('./Pages/addUser'));
const AddItem = lazy(() => import('./Pages/addItem'));
const RateCardMaster = lazy(() => import('./Pages/RateCardMaster'));
const AddOrder1 = lazy(() => import('./Pages/addOrder1'));
const PostPrinting = lazy(() => import('./Pages/PostPrinting'));
const OrderPage = lazy(() => import('./Pages/OrderPage'));
const AddTransaction = lazy(() => import('./Pages/AddTransaction'));
const AddTransaction1 = lazy(() => import('./Pages/addTransaction1'));
const TrialBalance = lazy(() => import('./Pages/TrialBalance'));
const Vendor = lazy(() => import('./Pages/vendor'));
const VendorDetails = lazy(() => import('./Pages/vendorDetails'));
const CustomerDetails = lazy(() => import('./Pages/CustomerDetails'));
const WhatsAppCloudDashboard = lazy(() => import('./Pages/WhatsAppCloudDashboard'));
const AllDelivery = lazy(() => import('./Reports/allDelivery'));
const AgingReport = lazy(() => import('./Reports/agingReport'));
const PurchaseOrder = lazy(() => import('./Pages/purchaseOrder'));
const CustomerReport = lazy(() => import('./Reports/customerReport'));
const ItemReport = lazy(() => import('./Reports/itemReport'));
const UserReport = lazy(() => import('./Reports/userReport'));
const TeamReport = lazy(() => import('./Reports/teamReport'));
const BusinessReports = lazy(() => import('./Reports/business/BusinessReports'));
const OpeningPartyBalanceEntry = lazy(() => import('./Pages/OpeningPartyBalanceEntry'));
const UpiCollectPublic = lazy(() => import('./Pages/UpiCollectPublic'));
const PublicInvoice = lazy(() => import('./Pages/PublicInvoice'));
const InvoicesList = lazy(() => import('./Pages/InvoicesList'));
const UpiPayment = lazy(() => import('./Pages/UpiPayment'));
const ApiIntegration = lazy(() => import('./Pages/ApiIntegration'));
const AllBills = lazy(() => import('./Reports/allBills'));
const DiaryUpload = lazy(() => import('./Pages/DiaryUpload'));
const Ledger = lazy(() => import('./Pages/Ledger'));
const DayBook = lazy(() => import('./Pages/DayBook'));
const BankReconciliation = lazy(() => import('./Pages/BankReconciliation'));
const GmailAccounts = lazy(() => import('./Pages/GmailAccounts'));
const LedgerGroups = lazy(() => import('./Pages/LedgerGroups'));
const OpeningBalance = lazy(() => import('./Pages/OpeningBalance'));
const ExcelUpload = lazy(() => import('./Pages/ExcelUpload'));
const OpeningBalanceUpload = lazy(() => import('./Pages/OpeningBalanceUpload'));
const BusinessProfileSettings = lazy(() => import('./Pages/BusinessProfileSettings'));
const NetworkFileSettings = lazy(() => import('./Pages/NetworkFileSettings'));
const MasterLists = lazy(() => import('./Pages/MasterLists'));
const Approvals = lazy(() => import('./Pages/Approvals'));
const GoLive = lazy(() => import('./Pages/GoLive'));
const DriveSync = lazy(() => import('./Pages/DriveSync'));
const AdminUserPermissions = lazy(() => import('./Pages/AdminUserPermissions'));
const AdminGroupPermissions = lazy(() => import('./Pages/AdminGroupPermissions'));

function RouteLoader() {
  return (
    <Stack alignItems="center" justifyContent="center" minHeight="50vh" spacing={2}>
      <CircularProgress size={32} />
      <Typography variant="body2" color="text.secondary">Loading page...</Typography>
    </Stack>
  );
}

function withSuspense(element) {
  return (
    <ErrorBoundary>
      <Suspense fallback={<RouteLoader />}>{element}</Suspense>
    </ErrorBoundary>
  );
}

function adminOnly(element) {
  return <RequireAdmin>{withSuspense(element)}</RequireAdmin>;
}

function accountsOnly(element) {
  return <RequireAccounts>{withSuspense(element)}</RequireAccounts>;
}

function rolesOnly(roles, element) {
  return <RequireRoles roles={roles}>{withSuspense(element)}</RequireRoles>;
}

export default function App() {
  useEffect(() => {
    if (import.meta.env.PROD) {
      const id = initVersionChecker();
      return () => clearInterval(id);
    }
  }, []);

  return (
    <Router>
      <ToastContainer />
      {/* Messages of every page; above full-screen forms and dialogs. */}
      <Toaster position="top-center" containerStyle={{ zIndex: 5000 }} />
      <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', color: 'text.primary' }}>
        <Routes>
          <Route path={ROUTES.ROOT} element={withSuspense(<Closed />)} />
          <Route path={ROUTES.LOGIN} element={withSuspense(<Closed />)} />
          <Route path={ROUTES.ADMIN_LOGIN} element={withSuspense(<Login />)} />
          <Route path={ROUTES.LOGIN_LINK} element={withSuspense(<LoginLink />)} />
          <Route path={ROUTES.PC_LINK} element={withSuspense(<LoginLink pc />)} />
          <Route path={ROUTES.REGISTER} element={<Navigate to={ROUTES.LOGIN} replace />} />
          <Route path={ROUTES.UPI_COLLECT_PUBLIC} element={withSuspense(<UpiCollectPublic />)} />
          <Route path={ROUTES.PUBLIC_INVOICE} element={withSuspense(<PublicInvoice />)} />
          <Route path={ROUTES.ATTENDANCE_SCAN} element={withSuspense(<AttendanceScan />)} />
          <Route path={ROUTES.WORKFLOW_APP} element={<RequireAuth>{withSuspense(<MobileWorkflow standalone />)}</RequireAuth>} />

          <Route element={<RequireAuth><ErrorBoundary><Layout /></ErrorBoundary></RequireAuth>}>
            <Route path={ROUTES.HOME} element={withSuspense(<Dashboard />)} />
            <Route path={ROUTES.DASHBOARD} element={<Navigate to={ROUTES.HOME} replace />} />

            <Route path={ROUTES.ATTENDANCE_REPORT} element={adminOnly(<AttendanceReport />)} />
            <Route path={ROUTES.OFFICE_PCS} element={adminOnly(<OfficePcs />)} />
            <Route path={ROUTES.DAILY_TASKS} element={adminOnly(<DailyTasks />)} />
            <Route path={ROUTES.ATTENDANCE_QR} element={adminOnly(<AttendanceQr />)} />
            <Route path={ROUTES.TASKS_NEW} element={withSuspense(<AddUsertask />)} />
            <Route path={ROUTES.ADD_CUSTOMER} element={rolesOnly([...new Set([...OFFICE_ROLES, ...ACCOUNT_ROLES])], <AddCustomer />)} />
            <Route path={ROUTES.ADD_USER} element={adminOnly(<AddUser />)} />
            <Route path={ROUTES.ADD_ITEM} element={adminOnly(<AddItem />)} />
            <Route path={ROUTES.RATE_CARD_MASTER} element={adminOnly(<RateCardMaster />)} />
            <Route path={ROUTES.EXCEL_UPLOAD} element={adminOnly(<ExcelUpload />)} />

            <Route path={ROUTES.ORDERS_NEW} element={withSuspense(<AddOrder1 />)} />
            <Route path={ROUTES.PURCHASE_ORDERS} element={adminOnly(<PurchaseOrder />)} />
            <Route path={ROUTES.POST_PRINTING_JOBS} element={rolesOnly(OFFICE_ROLES, <PostPrinting />)} />
            <Route path="/orderUpdate/:id" element={withSuspense(<OrderPage />)} />
            <Route path="/updateDelivery/:id" element={withSuspense(<OrderPage billing />)} />
            <Route path="/customers/:id" element={withSuspense(<CustomerDetails />)} />

            <Route path={ROUTES.RECEIPT} element={accountsOnly(<AddTransaction />)} />
            <Route path={ROUTES.PAYMENT} element={accountsOnly(<AddTransaction1 />)} />
            <Route path={ROUTES.TRIAL_BALANCE} element={accountsOnly(<TrialBalance />)} />
            <Route path={ROUTES.LEDGER_GROUPS} element={accountsOnly(<LedgerGroups />)} />
            <Route path={ROUTES.OPENING_BALANCE} element={accountsOnly(<OpeningBalance />)} />
            <Route path={ROUTES.OPENING_BALANCE_UPLOAD} element={accountsOnly(<OpeningBalanceUpload />)} />
            <Route path={ROUTES.DIARY_UPLOAD} element={accountsOnly(<DiaryUpload />)} />
            <Route path={`${ROUTES.DAY_BOOK}/:uuid`} element={accountsOnly(<DayBook />)} />
            <Route path={ROUTES.DAY_BOOK} element={accountsOnly(<DayBook />)} />
            <Route path={`${ROUTES.BANK_RECONCILIATION}/:uuid`} element={accountsOnly(<BankReconciliation />)} />
            <Route path={ROUTES.BANK_RECONCILIATION} element={accountsOnly(<BankReconciliation />)} />
            <Route path={ROUTES.ADD_PAYABLE} element={accountsOnly(<OpeningPartyBalanceEntry mode="payable" />)} />
            <Route path={ROUTES.ADD_RECEIVABLE} element={accountsOnly(<OpeningPartyBalanceEntry mode="receivable" />)} />
            <Route path={ROUTES.UPI_PAYMENT} element={accountsOnly(<UpiPayment />)} />

            <Route path={ROUTES.VENDORS} element={adminOnly(<Vendor />)} />
            <Route path="/vendors/:id" element={adminOnly(<VendorDetails />)} />

            <Route path={ROUTES.WHATSAPP} element={withSuspense(<WhatsAppCloudDashboard />)} />
            <Route path={ROUTES.ADMIN_API} element={adminOnly(<ApiIntegration />)} />

            <Route path="/reports/delivery" element={rolesOnly(EMAIL_ROLES, <AllDelivery />)} />
            <Route path={ROUTES.LEDGER} element={accountsOnly(<Ledger />)} />
            <Route path={ROUTES.AGING_REPORT} element={accountsOnly(<AgingReport />)} />
            <Route path="/reports/customers" element={adminOnly(<CustomerReport />)} />
            <Route path="/reports/items" element={adminOnly(<ItemReport />)} />
            <Route path="/reports/users" element={adminOnly(<UserReport />)} />
            <Route path={ROUTES.REPORTS_TEAM} element={adminOnly(<TeamReport />)} />
            <Route path={ROUTES.REPORTS_BUSINESS} element={adminOnly(<BusinessReports />)} />
            <Route path={ROUTES.REPORTS_BILLS} element={accountsOnly(<AllBills />)} />
            <Route path={ROUTES.INVOICES_LIST} element={rolesOnly([...ACCOUNT_ROLES, NAV_ROLES.OFFICE_STAFF], <InvoicesList />)} />

            <Route path={ROUTES.GMAIL_ACCOUNTS} element={adminOnly(<GmailAccounts />)} />

            <Route path={ROUTES.MASTER_LISTS} element={adminOnly(<MasterLists />)} />
            <Route path={`${ROUTES.MASTER_LISTS}/:kind`} element={adminOnly(<MasterLists />)} />
            {MOVED_PAGES.map(([from, to]) => <Route key={from} path={from} element={<MovedTo to={to} />} />)}
            <Route path={ROUTES.APPROVALS} element={adminOnly(<Approvals />)} />
            <Route path={ROUTES.GO_LIVE} element={adminOnly(<GoLive />)} />
            <Route path={ROUTES.DRIVE_SYNC} element={adminOnly(<DriveSync />)} />
            <Route path={ROUTES.ADMIN_BUSINESS_PROFILE} element={adminOnly(<BusinessProfileSettings />)} />
            <Route path={ROUTES.ADMIN_NETWORK_FILES} element={adminOnly(<NetworkFileSettings />)} />
            <Route path={ROUTES.ADMIN_USER_PERMISSIONS} element={adminOnly(<AdminUserPermissions />)} />
            <Route path={ROUTES.ADMIN_GROUP_PERMISSIONS} element={adminOnly(<AdminGroupPermissions />)} />

          </Route>

          <Route path="*" element={<Navigate to={ROUTES.HOME} replace />} />
        </Routes>
      </Box>
    </Router>
  );
}
