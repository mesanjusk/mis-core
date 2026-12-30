require("dotenv").config();

// Validate required environment variables before anything else starts
const REQUIRED_ENV_VARS = ['MONGO_URI', 'ACCESS_TOKEN_SECRET'];
const missingEnvVars = REQUIRED_ENV_VARS.filter((key) => !process.env[key]);
if (missingEnvVars.length > 0) {
  console.error(`[startup] Missing required environment variables: ${missingEnvVars.join(', ')}`);
  process.exit(1);
}

// Before anything that can call another service.
const { installOutboundGuard, isTestMode } = require("./utils/testMode");
if (isTestMode()) installOutboundGuard();

const express = require("express");
const cors = require("cors");
const mongoSanitize = require('express-mongo-sanitize');
const helmet = require("helmet");
const http = require("http");
const goLive = require("./services/goLiveService");
const connectDB = require("./config/mongo");
const { getReadiness } = require("./utils/readiness");
const compression = require("compression");
const { errorHandler, notFound } = require("./middleware/errorHandler");
const { uploadErrorHandler } = require("./middleware/uploadLimits");
const { drainPendingMetabspEvents } = require("./controllers/whatsappController");
const corsOptions = require("./config/corsOptions");
const { generalLimiter } = require("./middleware/rateLimit");
const logger = require("./utils/logger");
const { getHealthPayload } = require("./utils/releaseInfo");

// Handle unhandled promise rejections — log and exit gracefully
process.on("unhandledRejection", (reason) => {
  logger.error({ reason }, "Unhandled promise rejection");
  process.exit(1);
});
process.on("uncaughtException", (err) => {
  logger.fatal({ err }, "Uncaught exception");
  process.exit(1);
});

// Routers
const Users = require("./routes/Users");
const Usergroup = require("./routes/Usergroup");
const Customers = require("./routes/Customer");
const Customergroup = require("./routes/Customergroup");
const MobileVisibility = require("./routes/MobileVisibility");
const Taskgroup = require("./routes/Taskgroup");
const Items = require("./routes/Items");
const Itemgroup = require("./routes/Itemgroup");
const RateCard = require("./routes/RateCard");
const WeddingCardCatalog = require("./routes/WeddingCardCatalog");
const Orders = require("./routes/Order");
const Payment_mode = require("./routes/Payment_mode");
const Transaction = require("./routes/Transaction");
const Attendance = require("./routes/Attendance");
const Vendors = require("./routes/Vendor");
const Assignees = require("./routes/Assignees");
const Usertasks = require("./routes/Usertask");
const paymentFollowupRouter = require("./routes/paymentFollowup");
const Dashboard = require("./routes/Dashboard");
const WhatsAppCloud = require("./routes/WhatsAppCloud");
const Contacts = require("./routes/Contact");
const Chat = require("./routes/chat");
const webhookRouter = require("./routes/webhook");
const googleDriveOAuthRoutes = require("./routes/googleDriveOAuth");
// Legacy googleDriveToken route removed — use /api/google-drive instead
const DesignFiles = require("./routes/DesignFiles");
const DriveClientFolders = require("./routes/DriveClientFolders");
const BusinessReports = require("./routes/Reports");
const UpiPayments = require("./routes/UpiPayments");
const BusinessOps = require("./routes/BusinessOps");
const OrderWorkflowSteps = require("./routes/OrderWorkflowSteps");
const PurchaseOrder = require("./routes/PurchaseOrder");
const Scheduler = require("./routes/Scheduler");
const { initTaskDigestScheduler, initProofFollowupScheduler } = require("./services/messageScheduler");
const { initAttendanceReminderScheduler } = require("./services/attendanceReminderScheduler");
const { dispatchTextMessage, dispatchInteractiveButtons } = require("./controllers/whatsappController");
const { initSocket } = require("./socket");
const DiaryDraft = require("./routes/DiaryDraft");
const BankStatement = require("./routes/BankStatement");
const Gmail = require("./routes/Gmail");
const { initPrintSentSync } = require('./services/printSentService');
const { initPrintSentWhatsAppSync } = require('./services/printSentWhatsAppService');
const AccountsRouter = require("./routes/Accounts");
const BusinessProfile = require("./routes/BusinessProfile");
const NetworkFileSettings = require("./routes/NetworkFileSettings");
const SanjuskApi = require("./routes/SanjuskApi");
const PublicInvoiceRouter = require("./routes/PublicInvoice");

/**
 * Re-run inbound WhatsApp deliveries that were recorded but never processed.
 *
 * The webhook stores each delivery before acknowledging it, so a crash or a
 * processing failure no longer loses the message — this is what picks those
 * rows back up.
 */
const INBOUND_RETRY_INTERVAL_MS = 60 * 1000;

function initInboundWebhookRetry() {
  const timer = setInterval(async () => {
    try {
      const processed = await drainPendingMetabspEvents();
      if (processed) {
        logger.info({ processed }, '[whatsapp] reprocessed pending inbound deliveries');
      }
    } catch (err) {
      logger.error({ err: err.message }, '[whatsapp] inbound retry sweep failed');
    }
  }, INBOUND_RETRY_INTERVAL_MS);

  // Never hold the process open for the sweep alone.
  if (timer.unref) timer.unref();
}

const app = express();
const server = http.createServer(app);
initSocket(server);

// ---------- Security middleware ----------
app.use(helmet({
  crossOriginEmbedderPolicy: false, // allow embedded resources (e.g. WhatsApp media)
  contentSecurityPolicy: process.env.NODE_ENV === "production" ? undefined : false,
}));
app.use(cors(corsOptions));

// Render and Vercel both put a proxy in front of this server, so req.ip is the
// proxy's address unless the hop count is declared. Without it the rate
// limiter groups every user behind one key. TRUST_PROXY names how many hops to
// trust; the default of 1 matches a single platform proxy. Set it to 0 when
// running with nothing in front, so a client cannot spoof X-Forwarded-For.
const trustProxyHops = Number(process.env.TRUST_PROXY ?? 1);
app.set("trust proxy", Number.isFinite(trustProxyHops) ? trustProxyHops : 1);

// ---------- Core middleware ----------
app.use(
  express.json({
    limit: "5mb",
    verify: (_req, _res, buf) => { _req.rawBody = buf; },
  })
);
app.use(express.urlencoded({ extended: true, limit: "5mb" }));

// Sanitization runs AFTER the body parsers: mounted before them it only ever
// saw the query string, so a JSON body carrying operator keys like $ne reached
// the routes untouched. The parsers have already captured rawBody above, so
// webhook HMAC verification still sees the bytes as sent.
//
// allowDots: true — otherwise mongo-sanitize deletes any key containing a
// literal ".", which strips Meta's hub.mode / hub.verify_token / hub.challenge
// webhook verification query params before they reach the route handler.
app.use(mongoSanitize({ allowDots: true }));

app.use(compression());

// ---------- General rate limit (all /api routes) ----------
app.use("/api", generalLimiter);

// ---------- Health check ----------
// Adds `release` (the short deployed commit SHA) when the host provides one,
// so a deploy can be confirmed from outside. Nothing else about the
// environment is exposed here — see utils/releaseInfo.js.
app.get("/", (_req, res) => res.json(getHealthPayload()));

// "/" says the process is up; "/ready" says it can serve requests (database
// reachable). Kept apart so a database blip does not make the host restart a
// healthy process.
app.get("/ready", async (_req, res) => {
  const ready = await getReadiness();
  res.set("Cache-Control", "no-store").status(ready ? 200 : 503).json({ ok: ready });
});

// ---------- API routes ----------
// Test data is being removed: nothing may be saved for those seconds.
app.use("/api", (_req, res, next) => (goLive.isClearing() ? res.status(503).json({ success: false, message: "MIS is getting ready. Try again in a minute." }) : next()));
app.use("/api/go-live", require("./routes/GoLive"));
// Edits: only admins, and only after the super admin approved them.
app.use("/api", require("./middleware/editApproval"));
app.use("/api/approvals", require("./routes/Approvals"));
app.use("/api/users", Users);
app.use("/api/usergroup", Usergroup);
app.use("/api/customers", Customers);
app.use("/api/customergroup", Customergroup);
app.use("/api/mobile-visibility", MobileVisibility);
app.use("/api/taskgroup", Taskgroup);
app.use("/api/masters", require("./routes/MasterLists"));
app.use("/api/items", Items);
app.use("/api/itemgroup", Itemgroup);
app.use("/api/rate-cards/wedding-cards", WeddingCardCatalog);
app.use("/api/website-items", require("./routes/WebsiteItems"));
app.use("/api/item-designs", require("./routes/ItemDesigns"));
app.use("/api/item-options", require("./routes/ItemOptions"));
app.use("/api/item-prices", require("./routes/ItemPrices"));
app.use("/api/rate-cards", RateCard);
app.use("/api/excel-upload", require("./routes/ExcelUpload"));
app.use("/api/orders", Orders);
app.use("/api/payment_mode", Payment_mode);
app.use("/api/transaction", Transaction);
app.use("/api/attendance", Attendance);
app.use("/api/vendors", Vendors);
app.use("/api/assignees", Assignees);
app.use("/api/usertasks", Usertasks);
app.use("/api/paymentfollowup", paymentFollowupRouter);
app.use("/api/dashboard", Dashboard);
app.use("/api/whatsapp", WhatsAppCloud);
app.use("/api/contacts", Contacts);
app.use("/api/upi", UpiPayments);
app.use("/api/business-control", BusinessOps);
app.use("/api/business-profile", BusinessProfile);
app.use("/api/network-files", NetworkFileSettings);
// Advance → WhatsApp API: the SanjuSK WhatsApp integration. The inbound half is not here
// — SanjuSK pushes to /webhook/metabsp, which authenticates by HMAC.
app.use("/api/sanjusk", SanjuskApi);
app.use("/api/public-invoices", PublicInvoiceRouter);
app.use("/api/order-steps", OrderWorkflowSteps);
app.use("/api/purchaseorder", PurchaseOrder);
app.use("/api/scheduler", Scheduler);
app.use("/api/diary", DiaryDraft);
app.use("/api/bank-statement", BankStatement);
app.use("/api/accounts", AccountsRouter);
app.use("/api/ledger-groups", require("./routes/LedgerGroups"));
app.use("/api/ledgers", require("./routes/Ledgers"));
app.use("/api/google-drive", googleDriveOAuthRoutes);
app.use("/api/gmail", Gmail);
app.use("/api/design-files", DesignFiles);
app.use("/api/drive-client-folders", DriveClientFolders);
app.use("/api/reports", BusinessReports);
app.use("/api", Chat);

// ---------- WhatsApp webhook (no auth — Meta calls this directly) ----------
app.use("/webhook", webhookRouter);

// ---------- Legacy path redirects (308 permanent) ----------
// These keep old clients working while you migrate them to /api/* paths.
//
// Use req.url, NOT req.path: inside app.use() req.url is the path after the
// mount point *including the query string*, while req.path drops it. Redirecting
// with req.path silently stripped every query parameter, so paginated calls like
// /order/GetBillListPaged?page=4&limit=50 landed on /api/orders/GetBillListPaged
// with no params and always returned page 1 ("Load more" kept re-fetching the
// first page).
//
// 308 rather than 301 so the method and body survive the redirect: a 301 lets
// clients rewrite POST/PUT/PATCH into GET, which would silently drop writes.
const legacyRedirect = (prefix) => (req, res) => res.redirect(308, `${prefix}${req.url}`);
app.use("/user", legacyRedirect("/api/users"));
app.use("/customer", legacyRedirect("/api/customers"));
app.use("/order", legacyRedirect("/api/orders"));
app.use("/orders", legacyRedirect("/api/orders"));
app.use("/items", legacyRedirect("/api/items"));
app.use("/vendors", legacyRedirect("/api/vendors"));
app.use("/paymentfollowup", legacyRedirect("/api/paymentfollowup"));

// ---------- Init DB + schedulers ----------
const started = new Set();
/** Starts the automatic jobs that are switched on. Called again when one more is switched on. */
function startAutomation() {
  const { live, drive, whatsapp } = goLive.opened();
  const once = (name, on, run) => {
    if (!on || started.has(name)) return;
    started.add(name);
    run();
  };
  if (isTestMode()) logger.warn({ drive, whatsapp }, "TEST_MODE is on: email is off; Drive and WhatsApp as chosen in Test and go live.");
  once("drive", live || drive, () => {
    require('./services/designIntakeService').initDesignIntake();
    require('./services/designCoverageService').initDesignCoverage();
    require('./services/earlyPrintFolderService').initEarlyPrintFolders();
    require('./services/driveClientFolderService').initClientFolderSync();
  });
  once("whatsapp", live || whatsapp, () => {
    initTaskDigestScheduler();
    initProofFollowupScheduler();
    initAttendanceReminderScheduler({ sendText: dispatchTextMessage, sendButtons: dispatchInteractiveButtons });
    require('./services/sanjuskAttendancePoller').initSanjuskAttendancePoller();
    initInboundWebhookRetry();
  });
  once("live", live, () => {
    initPrintSentSync();
    initPrintSentWhatsAppSync();
  });
}
goLive.onChange(startAutomation);

(async () => {
  await require('./utils/copyOnStart').copyOnStart();
  await connectDB();
  await goLive.start();

  // The chart of accounts of this company. On its own: the lists below do not wait for it.
  require('./services/ledgerGroupSeedService').prepareLedgerGroups()
    .then((added) => { if (added) logger.info({ added }, "Ledger groups added"); })
    .catch((err) => logger.error({ err }, "The ledger groups could not be added"));

  // In test mode too: it only fills this database.
  require('./services/starterItemGroups').addStarterItemGroups()
    .then((added) => { if (added) logger.info({ added }, "Item groups added"); })
    .then(() => require('./services/starterItemGroups').addStarterWorkItems())
    .then((added) => { if (added) logger.info({ added }, "Items with a work list added"); })
    .then(() => require('./services/masterListsService').prepareMasterLists())
    .then((added) => { if (added) logger.info({ added }, "Names in use were added to the master lists"); })
    .catch((err) => logger.warn({ err }, "The starting lists could not be filled"));

  // Orders of sanjusk.in only move between lists of this database.
  require('./services/websiteOrderService').initWebsiteOrderSync();
  startAutomation();
})();

// ---------- Error handling ----------
app.use(notFound);
// Before the general handler: multer reports an oversized or over-count upload
// as its own error type, which would otherwise surface as an unexplained 500.
app.use(uploadErrorHandler);
app.use(errorHandler);

const PORT = Number(process.env.PORT) || 5000;
server.listen(PORT, () => {
  logger.info({ port: PORT }, "Server started");
  // Says in the log whether photo uploads can work, before staff find out.
  require("./utils/designCloudinary").checkAccounts()
    .then((photoStorage) => logger.info({ photoStorage }, "[photo-storage] accounts checked"))
    .catch(() => {});
});
