require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { recordSecurityEvent } = require("./services/securityEventChainService");
const requireAuth = require("./middleware/requireAuth");
const {
  requirePlatformAdmin,
  requireNotesAdmin,
  requireNotesMemberOrPlatformAdmin
} = require("./middleware/portalAccess");

const authRoutes = require("./routes/auth");
const founderRoutes = require("./routes/founder");
const profileRoutes = require("./routes/profile");
const chatRoutes = require("./routes/chat");
const notificationsRoutes = require("./routes/notifications");
const pushSubscriptionsRoutes = require("./routes/pushSubscriptions");
const announcementRoutes = require("./routes/announcements");
const marketingWalletRoutes = require("./routes/marketingWallet");
const walletRoutes = require("./routes/wallet");
const withdrawalRoutes = require("./routes/withdrawals");
const referralRoutes = require("./routes/referrals");
const depositRoutes = require("./routes/deposits");
const {
  startDepositRecoveryWorker,
  stopDepositRecoveryWorker
} = require("./services/depositRecoveryWorker");
const {
  startTranscriptionMinuteRecoveryWorker,
  stopTranscriptionMinuteRecoveryWorker
} = require("./services/transcriptionMinuteRecoveryWorker");
const {
  startMembershipRecoveryWorker,
  stopMembershipRecoveryWorker
} = require("./services/membershipRecoveryWorker");
const {
  startNotesPointsRecoveryWorker,
  stopNotesPointsRecoveryWorker
} = require("./services/notesPointsRecoveryWorker");
const {
  startDataEntryBidRecoveryWorker,
  stopDataEntryBidRecoveryWorker
} = require("./services/dataEntryBidRecoveryWorker");
const {
  startTranscriptionJobRotationWorker,
  stopTranscriptionJobRotationWorker
} = require("./services/transcriptionJobRotationWorker");
const {
  startPushOutboxWorker,
  stopPushOutboxWorker
} = require("./services/pushOutboxWorker");
const {
  startAccountRetentionWorker,
  stopAccountRetentionWorker
} = require("./services/accountRetentionWorker");
const depositDiagnosticsRoutes = require("./routes/depositDiagnostics");
const darajaCallbackRoutes = require("./routes/darajaCallbacks");
const darajaB2CCallbackRoutes = require("./routes/darajaB2CCallbacks");
const membershipRoutes = require("./routes/membership");
const adminMembershipPlanRoutes = require("./routes/adminMembershipPlans");
const adminMembershipReconciliationRoutes = require("./routes/adminMembershipReconciliation");
const adminOverviewRoutes = require("./routes/adminOverview");
const adminMembershipFulfilmentRoutes = require("./routes/adminMembershipFulfilment");
const adminUsersRoutes = require("./routes/adminUsers");
const adminSettingsRoutes = require("./routes/adminSettings");
const adminRevenueRoutes = require("./routes/adminRevenue");
const transcriptionRoutes = require("./routes/transcription");
const adminTranscriptionRoutes = require("./routes/adminTranscription");
const transcriptionLearningRoutes = require("./routes/transcriptionLearning");
const adminTranscriptionLearningRoutes = require("./routes/adminTranscriptionLearning");
const adminTranscriptionLearningAssetsRoutes = require("./routes/adminTranscriptionLearningAssets");
const TranscriptionSettings = require("./models/TranscriptionSettings");
const adminTranscriptionConfigRoutes = require("./routes/adminTranscriptionConfig");
const transcriptionWalletRoutes = require("./routes/transcriptionWallet");
const transcriptionMinutePurchasesRoutes = require("./routes/transcriptionMinutePurchases");
const adminTranscriptionMinuteReconciliationRoutes = require("./routes/adminTranscriptionMinuteReconciliation");
const transcriptionAssetsRoutes = require("./routes/transcriptionAssets");
const notesWalletRoutes = require("./routes/notesWallet");
const notesPointsTransactionsRoutes = require("./routes/notesPointsTransactions");
const notesWithdrawalsRoutes = require("./routes/notesWithdrawals");
const notesDashboardRoutes = require("./routes/notesDashboard");
const notesTasksRoutes = require("./routes/notesTasks");
const notesTutorialsRoutes = require("./routes/notesTutorials");
const dataEntryRoutes = require("./routes/dataEntry");
const dataEntryBidPurchasesRoutes = require("./routes/dataEntryBidPurchases");
const academicWritingRoutes = require("./routes/academicWriting");
const adminAcademicWritingRoutes = require("./routes/adminAcademicWriting");
const notesPointsPurchasesRoutes = require("./routes/notesPointsPurchases");
const adminNotesTasksRoutes = require("./routes/adminNotesTasks");
const adminNotesTutorialsRoutes = require("./routes/adminNotesTutorials");
const adminNotesAssetsRoutes = require("./routes/adminNotesAssets");
const adminNotesSubmissionsRoutes = require("./routes/adminNotesSubmissions");
const adminNotesPointsPackagesRoutes = require("./routes/adminNotesPointsPackages");
const adminDataEntryBidPackagesRoutes = require("./routes/adminDataEntryBidPackages");
const adminDataEntryRoutes = require("./routes/adminDataEntry");
const testimonialsRoutes = require("./routes/testimonials");
const adminTestimonialsRoutes = require("./routes/adminTestimonials");
const adminSecurityRoutes = require("./routes/adminSecurity");
const adminApiRequestsRoutes = require("./routes/adminApiRequests");
const adminBulkEmailRoutes = require("./routes/adminBulkEmail");
const aiRoutes = require("./routes/ai");
const { cleanupExpired: cleanupExpiredAIConversations } = require("./services/aiRetention");

const apiRequestMonitor = require("./middleware/apiRequestMonitor");

const app = express();

const PORT = Number(process.env.PORT) || 5001;

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error("Startup blocked: JWT_SECRET must contain at least 32 characters.");
  process.exit(1);
}

if (!process.env.MONGODB_URI) {
  console.error("Startup blocked: MONGODB_URI is not configured.");
  process.exit(1);
}

app.set("trust proxy", 1);

app.disable("x-powered-by");

app.use(helmet());

const allowedFrontendOrigins = (
  process.env.FRONTEND_ORIGINS ||
  process.env.FRONTEND_ORIGIN ||
  "http://127.0.0.1:8080"
)
  .split(",")
  .map(origin => origin.trim())
  .filter(Boolean);

for (const portalOrigin of [
  "https://primetaskworkspace.com",
  "https://www.primetaskworkspace.com",
  "https://operator.primetaskworkspace.com",
  "https://founder.primetaskworkspace.com"
]) {
  if (!allowedFrontendOrigins.includes(portalOrigin)) allowedFrontendOrigins.push(portalOrigin);
}

app.use(
  cors({
    origin: allowedFrontendOrigins,
    credentials: true
  })
);

app.use(express.json({ limit: "250kb" }));
app.use(cookieParser());
app.use(apiRequestMonitor);

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    service: "PrimeTask Workspace API",
    status: "running",
    timestamp: new Date().toISOString()
  });
});

function mountPlatformAdmin(path, routes) {
  app.use(path, requireAuth, requirePlatformAdmin, routes);
}

function mountNotesAdmin(path, routes) {
  app.use(path, requireAuth, requireNotesAdmin, routes);
}

function mountMemberNotes(path, routes) {
  app.use(path, requireAuth, requireNotesMemberOrPlatformAdmin, routes);
}

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many authentication requests. Try again later."
  },
  handler: async (req, res) => {
    try {
      await recordSecurityEvent({
        eventType: "rate_limit_triggered",
        severity: "warning",
        outcome: "denied",
        ipAddress: req.ip || null,
        userAgent: String(req.get("user-agent") || "").slice(0, 1000) || null,
        method: req.method,
        path: String(req.path || "").split("?")[0].slice(0, 500),
        statusCode: 429,
        requestId: req.id || null,
        message: "Authentication API rate limit exceeded."
      });
    } catch (error) {
      console.error("Global authentication rate-limit event recording failed:", {
        name: error?.name,
        code: error?.code,
        message: error?.message
      });
    }

    return res.status(429).json({
      success: false,
      message: "Too many authentication requests. Try again later."
    });
  }
});

app.use("/api/auth", authLimiter, authRoutes);
app.use("/api/founder", founderRoutes);
// Canonical versioned API plus the unversioned path used by the existing adapter.
app.use("/api/v1/ai", aiRoutes);
app.use("/api/ai", aiRoutes);
mountPlatformAdmin("/api/admin/ai", aiRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/notifications/push", pushSubscriptionsRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/announcements", announcementRoutes.user);
mountPlatformAdmin("/api/admin/announcements", announcementRoutes.admin);
app.use("/api/marketing-wallet", marketingWalletRoutes);
app.use("/api/transcription/wallet", transcriptionWalletRoutes);
app.use("/api/transcription/minute-purchases", transcriptionMinutePurchasesRoutes);
mountMemberNotes("/api/notes/wallet", notesWalletRoutes);
mountMemberNotes("/api/notes/points-transactions", notesPointsTransactionsRoutes);
app.use("/api/notes/withdrawals", requireAuth, notesWithdrawalsRoutes);
mountMemberNotes("/api/notes/dashboard", notesDashboardRoutes);
mountMemberNotes("/api/notes/tasks", notesTasksRoutes);
app.use("/api/notes/tutorials", notesTutorialsRoutes);
app.use("/api/data-entry", dataEntryRoutes);
app.use("/api/data-entry/bid-purchases", dataEntryBidPurchasesRoutes);
app.use("/api/academic-writing", academicWritingRoutes);
mountPlatformAdmin("/api/admin/academic-writing", adminAcademicWritingRoutes);
mountMemberNotes("/api/notes/points-purchases", notesPointsPurchasesRoutes);
mountNotesAdmin("/api/admin/notes/assets", adminNotesAssetsRoutes);
mountNotesAdmin("/api/admin/notes/tasks", adminNotesTasksRoutes);
mountNotesAdmin("/api/admin/notes/tutorials", adminNotesTutorialsRoutes);
mountNotesAdmin("/api/admin/notes/submissions", adminNotesSubmissionsRoutes);
mountNotesAdmin("/api/admin/notes/points-packages", adminNotesPointsPackagesRoutes);
mountPlatformAdmin("/api/admin/data-entry", adminDataEntryRoutes);
mountPlatformAdmin("/api/admin/data-entry/bid-packages", adminDataEntryBidPackagesRoutes);
mountPlatformAdmin("/api/admin/transcription/minute-purchases/reconciliation", adminTranscriptionMinuteReconciliationRoutes);
mountPlatformAdmin("/api/admin/transcription/assets", transcriptionAssetsRoutes);
mountPlatformAdmin("/api/admin/transcription/learning", adminTranscriptionLearningRoutes);
mountPlatformAdmin("/api/admin/transcription/learning/assets", adminTranscriptionLearningAssetsRoutes);
mountPlatformAdmin("/api/admin/transcription", adminTranscriptionRoutes);
mountPlatformAdmin("/api/admin/transcription/config", adminTranscriptionConfigRoutes);
app.use("/api/transcription/learning", transcriptionLearningRoutes);
app.use("/api/transcription", transcriptionRoutes);
app.use("/api/daraja/callback", darajaCallbackRoutes);
app.use("/api/payments/daraja/callback", darajaCallbackRoutes);
app.use("/api/daraja/callback/b2c", darajaB2CCallbackRoutes);
app.use("/api/wallet/deposits", depositDiagnosticsRoutes);
app.use("/api/wallet/deposits", depositRoutes);
app.use("/api/wallet", walletRoutes);
app.use("/api/wallet/withdrawals", withdrawalRoutes);
app.use("/api/referrals", referralRoutes);
app.use("/api/membership", membershipRoutes);
mountPlatformAdmin("/api/admin/membership-plans", adminMembershipPlanRoutes);
mountPlatformAdmin("/api/admin/membership-reconciliation", adminMembershipReconciliationRoutes);
mountPlatformAdmin("/api/admin/membership-fulfilment", adminMembershipFulfilmentRoutes);
mountPlatformAdmin("/api/admin/overview", adminOverviewRoutes);
mountPlatformAdmin("/api/admin/users", adminUsersRoutes);
mountPlatformAdmin("/api/admin/settings", adminSettingsRoutes);
mountPlatformAdmin("/api/admin/revenue", adminRevenueRoutes);
mountPlatformAdmin("/api/admin/reports", require("./routes/adminNetworkReports"));
app.use("/api/testimonials", testimonialsRoutes);
mountPlatformAdmin("/api/admin/testimonials", adminTestimonialsRoutes);
mountPlatformAdmin("/api/admin/security", adminSecurityRoutes);
mountPlatformAdmin("/api/admin/api-requests", adminApiRequestsRoutes);
app.use("/api/admin/bulk-email/unsubscribe", adminBulkEmailRoutes.unsubscribe);
mountPlatformAdmin("/api/admin/bulk-email", adminBulkEmailRoutes.router);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API route not found."
  });
});

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  // Invalid JSON sent by a client.
  if (error.type === "entity.parse.failed") {
    return res.status(400).json({
      success: false,
      message: "Invalid JSON request body."
    });
  }

  // Request body exceeds the configured JSON size limit.
  if (error.type === "entity.too.large") {
    return res.status(413).json({
      success: false,
      message: "Request payload is too large."
    });
  }

  // Invalid database identifiers or document validation.
  if (error.name === "CastError") {
    return res.status(400).json({
      success: false,
      message: "A supplied identifier is invalid."
    });
  }

  if (error.name === "ValidationError") {
    return res.status(400).json({
      success: false,
      message: "The supplied data failed validation."
    });
  }

  // A unique database field already exists.
  if (error.code === 11000) {
    return res.status(409).json({
      success: false,
      message: "A record with these details already exists."
    });
  }

  console.error("Unhandled server error:", {
    method: req.method,
    path: req.path,
    name: error.name || "Error",
    message: error.message || "Unknown error"
  });

  return res.status(500).json({
    success: false,
    message: "An unexpected server error occurred."
  });
});

let httpServer = null;

async function startServer() {
  try {
    await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 10000
    });

    console.log("MongoDB connected successfully.");

    const aiProviderConfiguration = await require("./models/AIProviderConfiguration").findOne({ key: "primetask-ai" }).lean();
    if (aiProviderConfiguration?.configuration) require("./services/aiProviderRegistry").applyAdminConfiguration(aiProviderConfiguration.configuration);

    startPushOutboxWorker();
    startAccountRetentionWorker();
    if (process.env.AI_EXPIRATION_CLEANUP_ENABLED !== "false") {
      const cleanupInterval = setInterval(() => cleanupExpiredAIConversations().catch(error => console.error("PrimeTask AI expiration cleanup failed:", error.message)), Number(process.env.AI_EXPIRATION_CLEANUP_INTERVAL_MS || 15 * 60 * 1000));
      cleanupInterval.unref();
      cleanupExpiredAIConversations().catch(error => console.error("PrimeTask AI initial expiration cleanup failed:", error.message));
    }
    startDepositRecoveryWorker();
    startTranscriptionMinuteRecoveryWorker();
    startMembershipRecoveryWorker();
    startNotesPointsRecoveryWorker();
    startDataEntryBidRecoveryWorker();
    adminBulkEmailRoutes.startBulkEmailQueue();

    const rotationSettings = await TranscriptionSettings.findOne({
      key: "transcription"
    }).select("rotationWorkerEnabled").lean();

    if (rotationSettings?.rotationWorkerEnabled === false) {
      console.log("Transcription job rotation worker is disabled by admin setting.");
    } else {
      startTranscriptionJobRotationWorker();
    }

    httpServer = app.listen(PORT, "0.0.0.0", () => {
      console.log(`PrimeTask Workspace API running on port ${PORT}.`);
      console.log(`Health endpoint: http://127.0.0.1:${PORT}/api/health`);
    });
  } catch (error) {
    console.error("Unable to connect to MongoDB:", error.message);
    process.exit(1);
  }
}

async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`${signal} received. Shutting down gracefully.`);

  const forceExit = setTimeout(() => {
    console.error("Graceful shutdown timed out.");
    process.exit(1);
  }, 10000);

  forceExit.unref();

  try {
    await stopTranscriptionJobRotationWorker();
    stopPushOutboxWorker();
    stopAccountRetentionWorker();
    stopDepositRecoveryWorker();
    stopTranscriptionMinuteRecoveryWorker();
    stopMembershipRecoveryWorker();
    stopNotesPointsRecoveryWorker();
    stopDataEntryBidRecoveryWorker();
    await adminBulkEmailRoutes.stopBulkEmailQueue();

    if (httpServer) {
      await new Promise((resolve, reject) => {
        httpServer.close(error => {
          if (error) reject(error);
          else resolve();
        });
      });
    }

    await mongoose.disconnect();
    clearTimeout(forceExit);
    console.log("HTTP server closed and MongoDB disconnected.");
    process.exit(0);
  } catch (error) {
    clearTimeout(forceExit);
    console.error("Error during graceful shutdown:", error.message);
    process.exit(1);
  }
}

let isShuttingDown = false;

process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));

startServer();
