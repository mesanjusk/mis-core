/** The Master Lists screen, or one list on it. */
export const listPath = (kind = '') => `/admin/lists${kind ? `/${kind}` : ''}`;

export const ROUTES = {
  ROOT: '/',
  LOGIN: '/login',
  LOGIN_LINK: '/login-link',
  PC_LINK: '/pc-link',
  // Typed by admins; no page links to it.
  ADMIN_LOGIN: '/admin-login',
  REGISTER: '/register',
  HOME: '/home',
  WORKFLOW_APP: '/workflow-app',
  DASHBOARD: '/dashboard',

  ATTENDANCE_REPORT: '/attendance/report',
  ATTENDANCE_QR: '/admin/attendance-qr',
  OFFICE_PCS: '/admin/office-pcs',
  DAILY_TASKS: '/admin/daily-tasks',
  PENDING_REASONS: listPath('pending-reasons'),
  // Printed inside the office QR: changing it breaks the printed copy.
  ATTENDANCE_SCAN: '/scan-attendance',

  TASKS_NEW: '/tasks/new',

  ADD_CUSTOMER: '/addCustomer',
  CUSTOMER_GROUPS: listPath('customer-groups'),
  ADD_ITEM: '/addItem',
  ITEM_GROUPS: listPath('item-groups'),
  TASK_GROUPS: listPath('task-groups'),
  ADD_USER: '/addUser',
  USER_GROUPS: listPath('user-groups'),

  ORDERS_NEW: '/orders/new',

  RECEIPT: '/accounts/receipt',
  PAYMENT: '/accounts/payment',
  UPI_COLLECT_PUBLIC: '/upi/collect/:transactionRef',
  PUBLIC_INVOICE: '/invoice/:shareToken',
  INVOICES_LIST: '/reports/invoices',
  UPI_PAYMENT: '/upi-payment',
  TRIAL_BALANCE: '/accounts/trial-balance',
  ADD_PAYABLE: '/addPayable',
  ADD_RECEIVABLE: '/addRecievable',

  VENDORS: '/vendors',

  WHATSAPP: '/whatsapp',

  REPORTS_CUSTOMERS: '/reports/customers',
  REPORTS_ITEMS: '/reports/items',
  REPORTS_USERS: '/reports/users',
  REPORTS_TEAM: '/reports/team',
  REPORTS_DELIVERY: '/reports/delivery',
  REPORTS_BUSINESS: '/reports/business',
  REPORTS_BILLS: '/allBills',
  AGING_REPORT: '/reports/aging',
  PURCHASE_ORDERS: '/purchase-orders',
  POST_PRINTING_JOBS: '/post-printing-jobs',
  RATE_CARD_MASTER: '/rate-cards',
  EXCEL_UPLOAD: '/excel-upload',

  LEDGER:                    '/accounts/ledger',
  DIARY_UPLOAD:              '/accounts/diary-upload',
  DAY_BOOK:                  '/accounts/day-book',
  BANK_RECONCILIATION:       '/accounts/bank-reconciliation',
  OPENING_BALANCE:           '/accounts/opening-balance',
  OPENING_BALANCE_UPLOAD:    '/accounts/opening-balance-upload',

  GMAIL_ACCOUNTS: '/gmail/accounts',

  PAYMENT_MODES: listPath('payment-modes'),
  LEDGER_ACCOUNTS: listPath('ledger-accounts'),
  LEDGER_GROUPS: '/accounts/ledger-groups',
  MASTER_LISTS: listPath(),

  ADMIN_BUSINESS_PROFILE: '/admin/business-profile',
  ADMIN_NETWORK_FILES: '/admin/network-files',
  ADMIN_API: '/admin/api',
  APPROVALS: '/admin/approvals',
  GO_LIVE: '/admin/go-live',
  DRIVE_SYNC: '/admin/drive-sync',
  ADMIN_USER_PERMISSIONS: '/admin/user-permissions',
  ADMIN_GROUP_PERMISSIONS: '/admin/group-permissions',
};
