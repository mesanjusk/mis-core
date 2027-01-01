const mongoose = require("mongoose");
const { v4: uuidv4 } = require("uuid");

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const UsersSchema = new mongoose.Schema({
  User_uuid: { type: String },
  // Additive identity key. New users are protected immediately; historical
  // rows are backfilled only after the integrity migration proves uniqueness.
  User_identity_key: { type: String, default: undefined, select: false },
  employeeId: { type: String },
  name: { type: String },
  phone: { type: String, unique: true, sparse: true },
  User_name: { type: String, required: true },
  Password: { type: String, required: true },

  /**
   * Bumped whenever every existing session for this user must stop working:
   * a password change, a role change, or an administrative revoke. Tokens
   * carry the value they were issued with, and requireAuth refuses any token
   * whose value is behind the stored one. Without it a long-lived token outlives
   * a demotion or a password reset.
   */
  Session_version: { type: Number, default: 0 },

  // The person's unused one-time login link (services/loginLinkService.js).
  Login_link: {
    type: new mongoose.Schema({ hash: String, expires_at: Date, sv: Number }, { _id: false }),
    default: undefined,
    select: false,
  },

  // An office PC, not a person: its browser is signed in by a link and has no
  // password. Since when it is signed in; unset while it is not.
  Office_pc: { type: Boolean, default: undefined },
  Office_pc_since: { type: Date },
  // On an office PC: the User_uuid of the people who sit at it.
  Pc_users: { type: [String], default: undefined },
  // On a person: names from the "fixed-tasks" master list, to do every day.
  Fixed_tasks: { type: [String], default: undefined },

  // Short-lived, single-use OAuth state rows. Stored on the existing Users
  // collection so starting an OAuth flow never needs to create another Mongo
  // collection (production can be at the provider collection limit).
  // select:false prevents these internal nonces/redirects from leaking through
  // normal user API responses.
  OAuth_states: {
    type: [{
      nonce: { type: String, required: true },
      purpose: { type: String, required: true },
      user_name: { type: String, default: '' },
      return_to: { type: String, default: '' },
      meta: { type: mongoose.Schema.Types.Mixed, default: null },
      expires_at: { type: Date, required: true },
    }],
    default: [],
    select: false,
  },

  Mobile_number: { type: String, required: true, unique: true },
  User_group: { type: String, required: true },
  Amount: { type: Number, required: true },
  // Legacy field retained for compatibility. New code should prefer the
  // explicit Ledger_account_uuid field below.
  AccountID: { type: String },
  Ledger_account_uuid: { type: String, default: '' },
  lastCustomerMessageAt: { type: Date },
  Allowed_Task_Groups: {
    type: [String],
    default: [],
  },
  // Which pipeline stage(s) this employee normally works — same enum as
  // VendorMaster.Capabilities so both feed the same stage-filtered assign
  // menu. Empty = no restriction (shows on every stage) so existing users
  // keep appearing everywhere until an admin tags them.
  Capabilities: {
    type: [String],
    enum: ['design', 'print', 'postprint', 'delivery'],
    default: [],
  },
  permissions: {
    type: {
      sidebarGroups: { type: [String], default: [] }, // empty = show all role-allowed groups
      canCreateOrders: { type: Boolean, default: true },
      canEditOrders:   { type: Boolean, default: true },
      canDeleteOrders: { type: Boolean, default: false },
      canViewReports:  { type: Boolean, default: true },
      canViewAccounts: { type: Boolean, default: true },
      canExportData:   { type: Boolean, default: false },
      // Accounting actions, split so that reading the ledger, posting to it and
      // removing from it can be granted separately. Deleting a financial record
      // defaults off, as canDeleteOrders does.
      canPostTransactions:   { type: Boolean, default: true },
      canEditTransactions:   { type: Boolean, default: true },
      canDeleteTransactions: { type: Boolean, default: false },
      // The chart of accounts. Changing it has to be granted.
      canViewLedgerGroups:         { type: Boolean, default: true },
      canCreateLedgerGroups:       { type: Boolean, default: false },
      canEditLedgerGroups:         { type: Boolean, default: false },
      canDeleteLedgerGroups:       { type: Boolean, default: false },
      canChangeLedgerGroupStatus:  { type: Boolean, default: false },
      // Integration actions that reach customers or external accounts.
      canUseEmail:           { type: Boolean, default: true },
      canManageDesignFiles:  { type: Boolean, default: true },
      // Governs the live WhatsApp message stream as well as the pages: every
      // authenticated socket used to receive every inbound message.
      canViewWhatsapp:       { type: Boolean, default: true },
      // Explicit admin opt-in; existing accounts without this flag cannot send.
      canSendWhatsapp:       { type: Boolean, default: false },
      // Allows this employee's registered WhatsApp number to create/update
      // attendance records through the WhatsApp attendance command flow.
      // Default true preserves existing behaviour until an admin turns it off.
      canMarkAttendanceWhatsapp: { type: Boolean, default: true },
      dashboardCards:  { type: [String], default: [] }, // empty = show all cards
      allowedWidgets:      { type: [String], default: [] }, // empty = allow all home widgets
      topNavHidden:        { type: [String], default: [] }, // top navbar dropdown labels hidden by admin
      footerHidden:        { type: [String], default: [] }, // navbar Quick menu 'More pages' labels hidden by admin
      menuHidden:          { type: [String], default: [] }, // top navbar menu item paths hidden by admin
      rightActionsHidden:  { type: [String], default: [] }, // navbar Quick menu action labels hidden by admin
      rightLinksHidden:    { type: [String], default: [] }, // navbar Quick menu shortcut labels hidden by admin
    },
    default: () => ({
      sidebarGroups: [],
      canCreateOrders: true,
      canEditOrders: true,
      canDeleteOrders: false,
      canViewReports: true,
      canViewAccounts: true,
      canExportData: false,
      canPostTransactions: true,
      canEditTransactions: true,
      canDeleteTransactions: false,
      canViewLedgerGroups: true,
      canCreateLedgerGroups: false,
      canEditLedgerGroups: false,
      canDeleteLedgerGroups: false,
      canChangeLedgerGroupStatus: false,
      canUseEmail: true,
      canManageDesignFiles: true,
      canViewWhatsapp: true,
      canSendWhatsapp: false,
      canMarkAttendanceWhatsapp: true,
      dashboardCards: [],
      allowedWidgets: [],
      topNavHidden: [],
      footerHidden: [],
      menuHidden: [],
      rightActionsHidden: [],
      rightLinksHidden: [],
    }),
  },
});

UsersSchema.pre('validate', function (next) {
  if (!this.User_uuid) this.User_uuid = uuidv4();
  if (this.isNew || this.User_identity_key) {
    this.User_identity_key = String(this.User_uuid || '').trim();
  }
  // Preserve AccountID for all existing consumers. Only copy it automatically
  // when it is already UUID-shaped; legacy names are resolved by the migration
  // against existing ledgers and are never auto-created or guessed here.
  const legacyAccountId = String(this.AccountID || '').trim();
  if (!this.Ledger_account_uuid && UUID_RE.test(legacyAccountId)) {
    this.Ledger_account_uuid = legacyAccountId;
  }
  next();
});

UsersSchema.index({ User_name: 1 });
UsersSchema.index({ User_group: 1 });
UsersSchema.index({ User_uuid: 1 });
UsersSchema.index(
  { User_identity_key: 1 },
  {
    unique: true,
    partialFilterExpression: { User_identity_key: { $type: 'string' } },
    name: 'User_identity_key_unique',
  }
);
UsersSchema.index({ Ledger_account_uuid: 1 });

module.exports = mongoose.model("Users", UsersSchema);