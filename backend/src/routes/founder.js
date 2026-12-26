"use strict";

const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("node:crypto");
const rateLimit = require("express-rate-limit");
const mongoose = require("mongoose");
const cloudinary = require("cloudinary").v2;

const User = require("../models/User");
const Membership = require("../models/Membership");
const TranscriptionMinuteWallet = require("../models/TranscriptionMinuteWallet");
const TranscriptionMinuteTransaction = require("../models/TranscriptionMinuteTransaction");
const Wallet = require("../models/Wallet");
const WalletTransaction = require("../models/WalletTransaction");
const TranscriptionWallet = require("../models/TranscriptionWallet");
const TranscriptionWalletTransaction = require("../models/TranscriptionWalletTransaction");
const NotesWallet = require("../models/NotesWallet");
const NotesTransaction = require("../models/NotesTransaction");
const DataEntryWallet = require("../models/DataEntryWallet");
const DataEntryTransaction = require("../models/DataEntryTransaction");
const MarketingWallet = require("../models/MarketingWallet");
const MarketingWalletTransaction = require("../models/MarketingWalletTransaction");
const TranscriptionJob = require("../models/TranscriptionJob");
const TranscriptionSettings = require("../models/TranscriptionSettings");
const TranscriptionSubmission = require("../models/TranscriptionSubmission");
const AcademicJob = require("../models/AcademicJob");
const AcademicApplication = require("../models/AcademicApplication");
const NotesTask = require("../models/NotesTask");
const NotesSubmission = require("../models/NotesSubmission");
const DataEntryOrder = require("../models/DataEntryOrder");
const DataEntrySubmission = require("../models/DataEntrySubmission");
const Device = require("../models/Device");
const DeviceRegistration = require("../models/DeviceRegistration");
const DeviceTransferRequest = require("../models/DeviceTransferRequest");
const SecurityEvent = require("../models/SecurityEvent");
const FounderAuditLog = require("../models/FounderAuditLog");
const FounderSession = require("../models/FounderSession");
const JobArchiveConfig = require("../models/JobArchiveConfig");
const JobArchiveEvent = require("../models/JobArchiveEvent");
const UserSession = require("../models/UserSession");
const FounderReferralHistory = require("../models/FounderReferralHistory");
const PlatformAnnouncement = require("../models/PlatformAnnouncement");
const securityEventChain = require("../services/securityEventChainService");
const { createAccountNotification } = require("../services/accountNotificationService");
const { COOKIE_NAME, createRequireFounderAuth, csrfProtection } = require("../middleware/requireFounderAuth");
const deviceAccessService = require("../services/deviceAccessService");
const { PERSISTENT_SESSION_COOKIE_MAX_AGE } = require("../services/authCookiePolicy");
const pushOutboxWorker = require("../services/pushOutboxWorker");
const transcriptionRotationWorker = require("../services/transcriptionJobRotationWorker");
const jobArchiveService = require("../services/jobArchiveService");

const router = express.Router();
const requireFounderAuth = createRequireFounderAuth();
const PROFILE_IMAGE_MAX_BYTES = 3 * 1024 * 1024;
const moneyWallets = [
  { name: "Workspace", model: Wallet, transactionModel: WalletTransaction, balanceField: "availableBalanceCents", pendingField: "pendingEarningsCents" },
  { name: "Transcription", model: TranscriptionWallet, transactionModel: TranscriptionWalletTransaction, balanceField: "availableBalanceCents", pendingField: null },
  { name: "Note-taking", model: NotesWallet, transactionModel: NotesTransaction, balanceField: "availableBalanceCents", pendingField: "reservedBalanceCents" },
  { name: "Data Entry", model: DataEntryWallet, transactionModel: DataEntryTransaction, balanceField: "availableBalanceCents", pendingField: "reservedBalanceCents" },
  { name: "Marketing rewards", model: MarketingWallet, transactionModel: MarketingWalletTransaction, balanceField: "balanceCents", pendingField: null }
];

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

function cloudinaryReady() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
  );
}

async function deleteCloudinaryImage(publicId) {
  if (!publicId || !cloudinaryReady()) return;
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: "image", invalidate: true });
  } catch (error) {
    console.error("Founder profile picture cleanup failed:", error.message);
  }
}

function founderProfile(user) {
  return {
    id: String(user._id),
    firstName: user.firstName,
    lastName: user.lastName,
    username: user.username,
    email: user.email,
    phone: user.phone,
    role: user.role,
    status: user.status,
    profilePictureUrl: user.profilePictureUrl || null,
    createdAt: user.createdAt || null
  };
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message: "Too many Founder sign-in attempts. Try again later." }
});

function cookieOptions(req, maxAge) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    ...(Number.isFinite(maxAge) ? { maxAge } : {})
  };
}

function clean(value, max = 1000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function pageParams(query) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 25));
  return { page, limit, skip: (page - 1) * limit };
}

function safeId(id) {
  return mongoose.isValidObjectId(id);
}

async function audit(req, data, session) {
  const [entry] = await FounderAuditLog.create([{
    actorUserId: req.user?._id || null,
    targetUserId: data.targetUserId || null,
    action: data.action,
    reason: data.reason || "",
    before: data.before || null,
    after: data.after || null,
    metadata: data.metadata || null,
    ipAddress: String(req.ip || "").slice(0, 100) || null,
    userAgent: String(req.get("user-agent") || "").slice(0, 1000) || null
  }], { session });
  return entry;
}

function accountDisplayName(account) {
  if (account?.username) return `@${account.username}`;
  const fullName = [account?.firstName, account?.lastName].filter(Boolean).join(" ");
  return fullName || "member account";
}

function publicUser(account) {
  if (!account) return null;
  return {
    username: account.username || null,
    firstName: account.firstName || "",
    lastName: account.lastName || ""
  };
}

function deviceDisplayName(device, fallback) {
  if (!device) return fallback;
  const parts = [device.deviceLabel, device.manufacturer, device.deviceModel, device.platform, device.browser]
    .map(value => typeof value === "string" ? value.trim() : "")
    .filter(Boolean);
  return parts.length ? parts.join(" ").slice(0, 140) : fallback;
}

function hasObjectId(value) {
  return /\b[a-f\d]{24}\b/i.test(String(value || ""));
}

function transferAuditDescription(row) {
  const decision = row.action.endsWith("approve") ? "approved" : "rejected";
  const details = row.metadata || {};
  const member = details.accountLabel || accountDisplayName(row.targetUserId);
  const previousDevice = details.oldDeviceLabel || "previous device";
  const proposedDevice = details.proposedDeviceLabel || "proposed device";
  return `Founder ${decision} a device transfer for ${member} from ${previousDevice} to ${proposedDevice}.`;
}

function activityDescription(event) {
  const description = event.message || event.eventType;
  if (!["device_transfer_completed", "device_transfer_rejected"].includes(event.eventType) || !hasObjectId(description)) {
    return description;
  }
  const decision = event.eventType === "device_transfer_completed" ? "approved" : "rejected";
  const actor = event.actorUserId ? accountDisplayName(event.actorUserId) : "A reviewer";
  return `${actor} ${decision} a device transfer for ${accountDisplayName(event.userId)} using ${deviceDisplayName(event.deviceId, "proposed device")}.`;
}

async function sendFounderSession(req, res, user) {
  const tokenId = crypto.randomUUID();
  await FounderSession.create({
    founderId: user._id,
    tokenId,
    ipAddress: String(req.ip || "").slice(0, 100) || null,
    userAgent: String(req.get("user-agent") || "").slice(0, 1000) || null
  });
  const token = jwt.sign(
    { sub: String(user._id), sv: Number(user.sessionVersion || 0), jti: tokenId },
    process.env.JWT_SECRET,
    { issuer: "primetask-founder-hq", audience: "primetask-founder-hq" }
  );
  const csrf = crypto.randomBytes(32).toString("base64url");
  res.cookie(COOKIE_NAME, token, cookieOptions(req, PERSISTENT_SESSION_COOKIE_MAX_AGE));
  res.cookie("ptw_founder_csrf", csrf, { ...cookieOptions(req, PERSISTENT_SESSION_COOKIE_MAX_AGE), httpOnly: false });
  return csrf;
}

router.post("/auth/login", loginLimiter, async (req, res) => {
  const identifier = clean(req.body?.identifier, 254).toLowerCase();
  const password = req.body?.password;
  if (!identifier || typeof password !== "string" || password.length > 72) {
    return res.status(400).json({ success: false, message: "Enter your Founder username or email and password." });
  }

  try {
    const user = await User.findOne({ $or: [{ email: identifier }, { username: identifier }] }).select("+passwordHash");
    const matches = user ? await bcrypt.compare(password, user.passwordHash) : false;
    if (!user || !matches || user.role !== "founder" || user.status !== "active") {
      await securityEventChain.recordSecurityEvent({
        eventType: "login_failed", severity: "warning", outcome: "denied",
        userId: user?._id || null, ipAddress: req.ip || null,
        userAgent: String(req.get("user-agent") || "").slice(0, 1000) || null,
        method: req.method, path: req.path, statusCode: 401,
        message: "Founder HQ sign-in rejected."
      }).catch(error => console.error("Founder login audit failed:", error.message));
      return res.status(401).json({ success: false, message: "Invalid Founder sign-in details." });
    }

    const deviceAccess = await deviceAccessService.authorizeLoginDevice(req, res, user);
    if (!deviceAccess.allowed) {
      return res.status(deviceAccess.status || 403).json({
        success: false,
        code: deviceAccess.code || "DEVICE_ACCESS_DENIED",
        message: deviceAccess.message || "This browser is not authorized."
      });
    }

    await securityEventChain.recordSecurityEvent({
      eventType: "login_success", severity: "info", outcome: "success", userId: user._id,
      ipAddress: req.ip || null, userAgent: String(req.get("user-agent") || "").slice(0, 1000) || null,
      method: req.method, path: req.path, statusCode: 200, message: "Founder signed in to Founder HQ."
    });
    await FounderAuditLog.create({
      actorUserId: user._id, action: "founder.login", reason: "Founder HQ sign-in",
      ipAddress: String(req.ip || "").slice(0, 100) || null,
      userAgent: String(req.get("user-agent") || "").slice(0, 1000) || null
    });
    const csrfToken = await sendFounderSession(req, res, user);
    return res.json({ success: true, csrfToken, founder: {
      username: user.username, email: user.email, title: "Founder"
    } });
  } catch (error) {
    console.error("Founder sign-in failed:", error.message);
    return res.status(503).json({ success: false, message: "Founder sign-in is temporarily unavailable." });
  }
});

router.use(requireFounderAuth);

router.get("/job-availability/stats", async (_req, res) => {
  try {
    return res.json({ success: true, stats: await jobArchiveService.dashboardStats() });
  } catch (error) {
    console.error("Founder job availability stats failed:", error.message);
    return res.status(503).json({ success: false, message: "Job availability statistics are temporarily unavailable." });
  }
});

router.get("/job-availability/config", async (_req, res) => {
  try {
    const config = await jobArchiveService.getConfig();
    return res.json({
      success: true,
      config,
      presets: [15, 30, 45, 60, 120, 360, 720, 1440, 2880, 10080]
    });
  } catch (error) {
    console.error("Founder job archive config lookup failed:", error.message);
    return res.status(503).json({ success: false, message: "Job archive configuration is temporarily unavailable." });
  }
});

router.put("/job-availability/config", csrfProtection, async (req, res) => {
  const globalDefaultDurationMinutes = Number(req.body?.globalDefaultDurationMinutes);
  const categoryDurations = Array.isArray(req.body?.categoryDurations) ? req.body.categoryDurations : [];
  if (!Number.isSafeInteger(globalDefaultDurationMinutes) || globalDefaultDurationMinutes < 1 || globalDefaultDurationMinutes > jobArchiveService.MAX_DURATION_MINUTES || categoryDurations.length > 200) {
    return res.status(400).json({ success: false, message: "Provide a valid global duration and no more than 200 category rules." });
  }
  const normalizedRules = [];
  for (const rule of categoryDurations) {
    const service = String(rule?.service || "").trim();
    const category = String(rule?.category || "").trim();
    const durationMinutes = Number(rule?.durationMinutes);
    if (!category || !Number.isSafeInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > jobArchiveService.MAX_DURATION_MINUTES) {
      return res.status(400).json({ success: false, message: "Each category rule needs a category and a valid whole-minute duration." });
    }
    try { jobArchiveService.normalizeService(service); } catch { return res.status(400).json({ success: false, message: "Each category rule needs a supported service." }); }
    normalizedRules.push({ service: jobArchiveService.normalizeService(service), category: category.slice(0, 120), durationMinutes });
  }
  try {
    const config = await JobArchiveConfig.findOneAndUpdate(
      { key: "job-availability" },
      { $set: { globalDefaultDurationMinutes, categoryDurations: normalizedRules, updatedBy: req.user._id, updatedAt: new Date() } },
      { returnDocument: "after", upsert: true, setDefaultsOnInsert: true, runValidators: true }
    );
    await audit(req, { action: "job_archive.config_updated", reason: "Updated job availability archive durations.", before: null, after: { globalDefaultDurationMinutes, categoryDurations: normalizedRules } });
    return res.json({ success: true, config });
  } catch (error) {
    console.error("Founder job archive config update failed:", error.message);
    return res.status(400).json({ success: false, message: "Job archive configuration could not be saved." });
  }
});

router.get("/job-availability/jobs", async (req, res) => {
  try {
    const result = await jobArchiveService.listJobs({
      service: clean(req.query.service, 40) || undefined,
      archiveStatus: ["active", "archived"].includes(req.query.archiveStatus) ? req.query.archiveStatus : undefined,
      category: clean(req.query.category, 120) || undefined,
      source: ["manual", "automatic"].includes(req.query.source) ? req.query.source : undefined,
      search: clean(req.query.search, 100) || undefined,
      publishedFrom: req.query.publishedFrom,
      publishedTo: req.query.publishedTo,
      archivedFrom: req.query.archivedFrom,
      archivedTo: req.query.archivedTo,
      page: pageParams(req.query).page,
      limit: pageParams(req.query).limit
    });
    return res.json({ success: true, ...result });
  } catch (error) {
    console.error("Founder job availability listing failed:", error.message);
    return res.status(400).json({ success: false, message: "Job availability records could not be loaded." });
  }
});

router.get("/job-availability/history", async (req, res) => {
  try {
    const filter = {};
    if (req.query.service) filter.jobType = jobArchiveService.normalizeService(req.query.service);
    if (safeId(req.query.jobId)) filter.jobId = req.query.jobId;
    if (["published", "archived", "unarchived", "deadline_updated"].includes(req.query.eventType)) filter.eventType = req.query.eventType;
    const { page, limit, skip } = pageParams(req.query);
    const [events, total] = await Promise.all([
      JobArchiveEvent.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).populate("actorUserId", "firstName lastName username").lean(),
      JobArchiveEvent.countDocuments(filter)
    ]);
    return res.json({ success: true, events, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error("Founder archive history lookup failed:", error.message);
    return res.status(400).json({ success: false, message: "Archive history could not be loaded." });
  }
});

router.post("/job-availability/:service/:id/archive", csrfProtection, async (req, res) => {
  if (!safeId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid job ID." });
  const reason = clean(req.body?.reason, 500) || "Archived by Founder.";
  try {
    const job = await jobArchiveService.archiveJob({ service: req.params.service, jobId: req.params.id, source: "manual", actorUserId: req.user._id, reason });
    if (!job) return res.status(409).json({ success: false, message: "Only an unassigned public job can be archived." });
    await audit(req, { action: "job_archive.manual", reason, metadata: { service: req.params.service, jobId: req.params.id } });
    return res.json({ success: true, job: jobArchiveService.serializeJob(req.params.service, job) });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message || "Job could not be archived." });
  }
});

router.post("/job-availability/:service/:id/unarchive", csrfProtection, async (req, res) => {
  if (!safeId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid job ID." });
  const durationMinutes = req.body?.durationMinutes === undefined ? undefined : Number(req.body.durationMinutes);
  const reason = clean(req.body?.reason, 500) || "Restored by Founder.";
  try {
    const job = await jobArchiveService.unarchiveJob({ service: req.params.service, jobId: req.params.id, durationMinutes, actorUserId: req.user._id, reason });
    if (!job) return res.status(404).json({ success: false, message: "Archived job not found." });
    await audit(req, { action: "job_archive.manual_restore", reason, metadata: { service: req.params.service, jobId: req.params.id, durationMinutes: job.archiveDurationMinutes } });
    return res.json({ success: true, job: jobArchiveService.serializeJob(req.params.service, job) });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message || "Job could not be restored." });
  }
});

router.patch("/job-availability/:service/:id/deadline", csrfProtection, async (req, res) => {
  if (!safeId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid job ID." });
  try {
    const job = await jobArchiveService.updateDeadline({ service: req.params.service, jobId: req.params.id, durationMinutes: req.body?.durationMinutes === undefined ? undefined : Number(req.body.durationMinutes), archiveAt: req.body?.archiveAt, actorUserId: req.user._id, reason: clean(req.body?.reason, 500) || "Archive deadline updated by Founder." });
    if (!job) return res.status(404).json({ success: false, message: "Job not found." });
    await audit(req, { action: "job_archive.deadline_updated", reason: clean(req.body?.reason, 500) || "Archive deadline updated by Founder.", metadata: { service: req.params.service, jobId: req.params.id } });
    return res.json({ success: true, job: jobArchiveService.serializeJob(req.params.service, job) });
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message || "Archive deadline could not be updated." });
  }
});

router.get("/auth/session", (req, res) => res.json({
  success: true,
  csrfToken: req.cookies?.ptw_founder_csrf || null,
  founder: { ...founderProfile(req.user), title: "Founder" }
}));

router.get("/profile", (req, res) => res.json({ success: true, profile: founderProfile(req.user) }));

router.get("/device-transfers", async (_req, res) => {
  try {
    const requests = await DeviceTransferRequest.find({ status: "pending" })
      .sort({ createdAt: 1 })
      .limit(100)
      .populate("userId", "firstName lastName username email status")
      .populate("oldDeviceId", "status deviceLabel manufacturer deviceModel platform osVersion browser browserVersion deviceType registeredAt lastSeenAt lastKnownIp lastUserAgent")
      .populate("proposedDeviceId", "status deviceLabel manufacturer deviceModel platform osVersion browser browserVersion deviceType registeredAt lastSeenAt lastKnownIp lastUserAgent")
      .lean();
    return res.json({ success: true, requests });
  } catch (error) {
    console.error("Founder device transfer lookup failed:", error.message);
    return res.status(503).json({ success: false, message: "Device transfer requests are temporarily unavailable." });
  }
});

router.post("/device-transfers/:requestId/:decision", csrfProtection, async (req, res) => {
  if (!safeId(req.params.requestId)) {
    return res.status(400).json({ success: false, message: "Invalid transfer request ID." });
  }
  const decision = req.params.decision;
  if (!["approve", "reject"].includes(decision)) {
    return res.status(404).json({ success: false, message: "Transfer review action not found." });
  }

  let session;
  let approvedNotificationId = null;
  try {
    session = await mongoose.startSession();
    let reviewed;
    await session.withTransaction(async () => {
      const transfer = await DeviceTransferRequest.findById(req.params.requestId).session(session);
      if (!transfer) {
        const error = new Error("Transfer request was not found.");
        error.statusCode = 404;
        throw error;
      }
      if (transfer.status !== "pending") {
        const error = new Error("This transfer request is no longer pending.");
        error.statusCode = 409;
        throw error;
      }

      const now = new Date();
      const account = await User.findById(transfer.userId)
        .select("_id firstName lastName username status")
        .session(session);
      const oldDevice = await Device.findById(transfer.oldDeviceId)
        .select("deviceLabel manufacturer deviceModel platform browser status")
        .session(session);
      const proposedDevice = await Device.findById(transfer.proposedDeviceId)
        .select("deviceLabel manufacturer deviceModel platform browser status")
        .session(session);
      const memberLabel = accountDisplayName(account);
      const oldDeviceLabel = deviceDisplayName(oldDevice, "previous device");
      const proposedDeviceLabel = deviceDisplayName(proposedDevice, "proposed device");
      const before = {
        status: transfer.status,
        userId: String(transfer.userId),
        oldDeviceId: String(transfer.oldDeviceId),
        proposedDeviceId: String(transfer.proposedDeviceId)
      };

      if (decision === "approve") {
        if (!account || account.status !== "active") {
          const error = new Error("The account is missing or inactive.");
          error.statusCode = 409;
          throw error;
        }
        const oldRegistration = await DeviceRegistration.findById(transfer.oldRegistrationId).session(session);
        if (!oldRegistration || String(oldRegistration.userId) !== String(transfer.userId) || String(oldRegistration.deviceId) !== String(transfer.oldDeviceId)) {
          const error = new Error("The original device registration no longer matches this request.");
          error.statusCode = 409;
          throw error;
        }
        if (!proposedDevice || proposedDevice.status !== "active") {
          const error = new Error("The proposed browser is unavailable or banned.");
          error.statusCode = 409;
          throw error;
        }

        const activeRegistration = await DeviceRegistration.findOne({ userId: transfer.userId, status: "active" }).session(session);
        if (activeRegistration) {
          if (String(activeRegistration._id) !== String(oldRegistration._id) || oldRegistration.status !== "active") {
            const error = new Error("The account's active device changed. Review the request again.");
            error.statusCode = 409;
            throw error;
          }
          const revokeResult = await DeviceRegistration.updateOne(
            { _id: oldRegistration._id, userId: transfer.userId, deviceId: transfer.oldDeviceId, status: "active" },
            { $set: { status: "revoked", revokedAt: now, revokedReason: "Device transfer approved by Founder.", reviewedByAdminId: req.user._id } },
            { session }
          );
          if (revokeResult.modifiedCount !== 1) {
            const error = new Error("The original device registration changed during review.");
            error.statusCode = 409;
            throw error;
          }
        } else if (oldRegistration.status !== "revoked") {
          const error = new Error("The original registration is not in an expected state.");
          error.statusCode = 409;
          throw error;
        }

        const newRegistration = new DeviceRegistration({
          userId: transfer.userId,
          deviceId: transfer.proposedDeviceId,
          status: "active",
          registeredAt: now,
          lastSeenAt: now,
          reviewedByAdminId: req.user._id
        });
        await newRegistration.save({ session });
        await UserSession.updateMany(
          { userId: transfer.userId, deviceId: transfer.oldDeviceId, revokedAt: null },
          { $set: { revokedAt: now, revokedReason: "Device transfer approved" } },
          { session }
        );
        transfer.status = "approved";
        transfer.approvedAt = now;
        reviewed = { status: transfer.status };
      } else {
        transfer.status = "rejected";
        transfer.rejectedAt = now;
        reviewed = { status: transfer.status };
      }

      transfer.reviewedByAdminId = req.user._id;
      transfer.reviewedAt = now;
      transfer.reviewReason = null;
      await transfer.save({ session });

      const action = decision === "approve" ? "device-transfer.approve" : "device-transfer.reject";
      const after = { ...before, status: transfer.status };
      await audit(req, {
        action,
        reason: `Founder ${decision === "approve" ? "approved" : "rejected"} a device transfer for ${memberLabel} from ${oldDeviceLabel} to ${proposedDeviceLabel}.`,
        targetUserId: transfer.userId,
        before,
        after,
        metadata: {
          transferRequestId: String(transfer._id),
          oldRegistrationId: String(transfer.oldRegistrationId),
          oldDeviceId: String(transfer.oldDeviceId),
          proposedDeviceId: String(transfer.proposedDeviceId),
          accountLabel: memberLabel,
          oldDeviceLabel,
          proposedDeviceLabel,
          reviewedAt: now.toISOString()
        }
      }, session);

      await securityEventChain.recordSecurityEvent({
        eventType: decision === "approve" ? "device_transfer_completed" : "device_transfer_rejected",
        severity: "warning",
        outcome: decision === "approve" ? "success" : "denied",
        userId: transfer.userId,
        actorUserId: req.user._id,
        targetUserId: transfer.userId,
        deviceId: transfer.proposedDeviceId,
        ipAddress: req.ip || null,
        userAgent: String(req.get("user-agent") || "").slice(0, 1000),
        method: req.method,
        path: String(req.originalUrl || req.path).slice(0, 500),
        requestId: req.id || null,
        message: `Founder ${decision === "approve" ? "approved" : "rejected"} a device transfer for ${memberLabel} from ${oldDeviceLabel} to ${proposedDeviceLabel}.`
      }, { session });

      const approvalNotification = await createAccountNotification({
        recipientId: transfer.userId,
        type: "account_security",
        title: `Device transfer ${decision === "approve" ? "approved" : "rejected"}`,
        body: (decision === "approve"
          ? `A Founder approved the device transfer for ${memberLabel} from ${oldDeviceLabel} to ${proposedDeviceLabel}.`
          : `A Founder rejected the device transfer request for ${memberLabel} from ${oldDeviceLabel} to ${proposedDeviceLabel}. Your existing device registration was not replaced.`).slice(0, 500),
        category: "security",
        url: "/dashboard/profile.html",
        dedupeKey: `security:device-transfer:${transfer._id}:${decision === "approve" ? "approved" : "rejected"}`,
        session
      });
      if (decision === "approve") {
        approvedNotificationId = approvalNotification._id;
      }
      reviewed = { status: transfer.status, reviewedAt: now };
    });
    if (approvedNotificationId) {
      await pushOutboxWorker
        .dispatchPushNotificationImmediately(approvedNotificationId)
        .catch(error => console.error("Transfer approval push dispatch failed:", error.message));
    }
    return res.json({ success: true, message: `Device transfer ${decision === "approve" ? "approved" : "rejected"}.`, data: reviewed });
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
    console.error(`Founder device transfer ${decision} failed:`, error.message);
    return res.status(503).json({ success: false, message: `Device transfer ${decision} could not be completed.` });
  } finally {
    if (session) await session.endSession().catch(error => console.error("Founder transfer session cleanup failed:", error.message));
  }
});

router.patch("/profile", csrfProtection, async (req, res) => {
  const allowed = ["firstName", "lastName", "phone"];
  const submitted = Object.keys(req.body || {});
  if (!submitted.length || submitted.some(key => !allowed.includes(key))) {
    return res.status(400).json({ success: false, message: "Only first name, last name, and phone number can be updated here." });
  }

  const updates = {};
  for (const key of allowed) {
    if (!Object.prototype.hasOwnProperty.call(req.body, key)) continue;
    if (typeof req.body[key] !== "string") {
      return res.status(400).json({ success: false, message: "Profile fields must be text." });
    }
    const value = req.body[key].trim();
    const max = key === "phone" ? 25 : 60;
    if (!value || value.length > max) {
      return res.status(400).json({ success: false, message: `${key} must be provided and no longer than ${max} characters.` });
    }
    if (key === "phone" && value.length < 7) {
      return res.status(400).json({ success: false, message: "Enter a valid phone number." });
    }
    updates[key] = value;
  }

  try {
    Object.assign(req.user, updates);
    await req.user.save();
    return res.json({ success: true, message: "Founder profile updated.", profile: founderProfile(req.user) });
  } catch (error) {
    console.error("Founder profile update failed:", error.message);
    return res.status(500).json({ success: false, message: "Unable to update the Founder profile." });
  }
});

router.post("/profile/picture/signature", csrfProtection, (req, res) => {
  if (!cloudinaryReady()) {
    return res.status(503).json({ success: false, message: "Profile-picture storage is not configured on the server." });
  }

  const size = Number(req.body?.size);
  const originalName = typeof req.body?.originalName === "string" ? req.body.originalName : "";
  const mimeType = typeof req.body?.type === "string" ? req.body.type.toLowerCase() : "";
  if (!Number.isSafeInteger(size) || size < 1 || size > PROFILE_IMAGE_MAX_BYTES) {
    return res.status(400).json({ success: false, message: "Image must be larger than zero bytes and no more than 3 MB." });
  }
  if (!new Set(["image/jpeg", "image/png", "image/webp"]).has(mimeType) || !/\.(jpe?g|png|webp)$/i.test(originalName)) {
    return res.status(400).json({ success: false, message: "Choose a JPEG, PNG, or WebP image." });
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const publicId = `primetask-workspace/founder-profiles/${String(req.user._id)}_${crypto.randomUUID()}`;
  const params = { timestamp, public_id: publicId, overwrite: false, allowed_formats: "jpg,png,webp" };
  try {
    const signature = cloudinary.utils.api_sign_request(params, process.env.CLOUDINARY_API_SECRET);
    return res.json({ success: true, cloudName: process.env.CLOUDINARY_CLOUD_NAME, apiKey: process.env.CLOUDINARY_API_KEY, signature, params });
  } catch (error) {
    console.error("Founder profile picture signing failed:", error.message);
    return res.status(502).json({ success: false, message: "Could not authorize the image upload." });
  }
});

router.post("/profile/picture/complete", csrfProtection, async (req, res) => {
  const publicId = req.body?.publicId;
  const userId = String(req.user._id);
  const escapedUserId = userId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const expectedPattern = new RegExp(`^primetask-workspace/founder-profiles/${escapedUserId}_[0-9a-f-]{36}$`, "i");
  if (typeof publicId !== "string" || !expectedPattern.test(publicId)) {
    return res.status(400).json({ success: false, message: "Invalid profile-picture asset reference." });
  }
  if (!cloudinaryReady()) {
    return res.status(503).json({ success: false, message: "Profile-picture storage is not configured on the server." });
  }

  let accepted = false;
  try {
    const asset = await cloudinary.api.resource(publicId, { resource_type: "image", type: "upload" });
    const bytes = Number(asset.bytes);
    if (
      asset.public_id !== publicId || asset.resource_type !== "image" || asset.type !== "upload" ||
      !new Set(["jpg", "jpeg", "png", "webp"]).has(String(asset.format || "").toLowerCase()) ||
      !Number.isSafeInteger(bytes) || bytes < 1 || bytes > PROFILE_IMAGE_MAX_BYTES ||
      typeof asset.secure_url !== "string" ||
      !asset.secure_url.startsWith(`https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/`)
    ) {
      return res.status(422).json({ success: false, message: "Cloudinary image verification failed." });
    }

    const user = await User.findById(userId).select("+profilePicturePublicId");
    if (!user || user.role !== "founder") {
      return res.status(404).json({ success: false, message: "Founder account not found." });
    }
    const oldPublicId = user.profilePicturePublicId;
    user.profilePictureUrl = asset.secure_url;
    user.profilePicturePublicId = asset.public_id;
    await user.save();
    accepted = true;
    await deleteCloudinaryImage(oldPublicId);
    return res.json({ success: true, message: "Founder profile picture updated.", profilePictureUrl: user.profilePictureUrl });
  } catch (error) {
    console.error("Founder profile picture verification failed:", error.message);
    return res.status(502).json({ success: false, message: "Unable to verify and save the profile picture." });
  } finally {
    if (!accepted) await deleteCloudinaryImage(publicId);
  }
});

router.delete("/profile/picture", csrfProtection, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select("+profilePicturePublicId");
    if (!user || user.role !== "founder") {
      return res.status(404).json({ success: false, message: "Founder account not found." });
    }
    const oldPublicId = user.profilePicturePublicId;
    user.profilePictureUrl = null;
    user.profilePicturePublicId = null;
    await user.save();
    await deleteCloudinaryImage(oldPublicId);
    return res.json({ success: true, message: "Founder profile picture removed." });
  } catch (error) {
    console.error("Founder profile picture removal failed:", error.message);
    return res.status(500).json({ success: false, message: "Unable to remove the profile picture." });
  }
});

router.post("/auth/logout", csrfProtection, async (req, res) => {
  try {
    const payload = jwt.verify(req.cookies[COOKIE_NAME], process.env.JWT_SECRET, {
      issuer: "primetask-founder-hq", audience: "primetask-founder-hq"
    });
    const revoked = await FounderSession.updateOne(
      { founderId: req.user._id, tokenId: payload.jti, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: "Founder sign-out" } }
    );
    if (revoked.matchedCount !== 1 && revoked.modifiedCount !== 1) {
      const alreadyRevoked = await FounderSession.findOne({
        founderId: req.user._id,
        tokenId: payload.jti,
        revokedAt: { $ne: null }
      }).select("_id");
      if (!alreadyRevoked) {
        return res.status(503).json({ success: false, message: "Sign-out could not be confirmed. Retry." });
      }
    }
    await securityEventChain.recordSecurityEvent({
      eventType: "logout", severity: "info", outcome: "success", userId: req.user._id,
      ipAddress: req.ip || null, userAgent: String(req.get("user-agent") || "").slice(0, 1000) || null,
      method: req.method, path: req.path, statusCode: 200, message: "Founder signed out of Founder HQ."
    });
    await audit(req, { action: "founder.logout", reason: "Founder HQ sign-out" });
  } catch (error) {
    console.error("Founder logout audit failed:", error.message);
    return res.status(503).json({ success: false, message: "Sign-out could not be recorded. Try again." });
  }
  res.clearCookie(COOKIE_NAME, cookieOptions(req, PERSISTENT_SESSION_COOKIE_MAX_AGE));
  res.clearCookie("ptw_founder_csrf", { ...cookieOptions(req, PERSISTENT_SESSION_COOKIE_MAX_AGE), httpOnly: false });
  return res.json({ success: true });
});

router.get("/dashboard", async (req, res) => {
  try {
    const sinceDay = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const sinceWeek = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const jobModels = [
      ["transcription", TranscriptionJob], ["academic-writing", AcademicJob],
      ["note-taking", NotesTask], ["data-entry", DataEntryOrder]
    ];
    const [totalMembers, activeMembers, inactiveMembers, suspendedMembers, newMembersToday,
      recentMembers, minuteTotals, ...serviceResults] = await Promise.all([
      User.countDocuments({ role: "user" }),
      User.countDocuments({ role: "user", status: "active" }),
      User.countDocuments({ role: "user", status: "inactive" }),
      User.countDocuments({ role: "user", status: "suspended" }),
      User.countDocuments({ role: "user", createdAt: { $gte: sinceDay } }),
      User.find({ role: "user" }).select("firstName lastName username status createdAt lastLoginAt selectedService").sort({ createdAt: -1 }).limit(8).lean(),
      TranscriptionMinuteWallet.aggregate([{ $group: { _id: null, available: { $sum: "$availableMinutes" }, purchased: { $sum: "$totalPurchasedMinutes" }, spent: { $sum: "$totalSpentMinutes" } } }]),
      ...jobModels.map(async ([service, Model]) => ({ service, total: await Model.countDocuments({}), statuses: await Model.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]) }))
    ]);
    const wallets = await Promise.all(moneyWallets.map(async service => {
      const [totals] = await service.model.aggregate([{ $group: { _id: null, availableCents: { $sum: `$${service.balanceField}` }, pendingCents: service.pendingField ? { $sum: `$${service.pendingField}` } : { $sum: { $literal: 0 } } } }]);
      return { service: service.name, availableCents: Number(totals?.availableCents || 0), pendingCents: Number(totals?.pendingCents || 0) };
    }));
    const serviceJobs = serviceResults.map(item => ({ service: item.service, total: item.total, statuses: item.statuses }));
    const totalJobs = serviceJobs.reduce((sum, item) => sum + item.total, 0);
    const weeklyMembers = await User.countDocuments({ role: "user", createdAt: { $gte: sinceWeek } });
    const recentSecurityEvents = await SecurityEvent.find({ createdAt: { $gte: sinceWeek } }).sort({ createdAt: -1 }).limit(8).select("eventType outcome severity message createdAt userId").populate("userId", "username firstName lastName").lean();
    return res.json({ success: true, generatedAt: new Date().toISOString(), metrics: {
      totalMembers, activeMembers, inactiveMembers, suspendedMembers, newMembersToday,
      newMembersThisWeek: weeklyMembers, totalJobs, minuteBalance: minuteTotals[0] || { available: 0, purchased: 0, spent: 0 }, wallets, serviceJobs
    }, recentMembers, recentSecurityEvents });
  } catch (error) {
    console.error("Founder dashboard query failed:", error.message);
    return res.status(503).json({ success: false, message: "Founder dashboard data is temporarily unavailable." });
  }
});

router.get("/users", async (req, res) => {
  try {
    const { page, limit, skip } = pageParams(req.query);
    const filter = { role: "user" };
    if (["active", "inactive", "suspended"].includes(req.query.status)) filter.status = req.query.status;
    const query = clean(req.query.q, 120);
    if (query) {
      const regex = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [{ firstName: regex }, { lastName: regex }, { username: regex }, { email: regex }];
      if (safeId(query)) filter.$or.push({ _id: query });
    }
    const [users, total] = await Promise.all([
      User.find(filter).select("firstName lastName username email phone profilePictureUrl role status selectedService referredBy lastLoginAt createdAt").populate("referredBy", "firstName lastName username").sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      User.countDocuments(filter)
    ]);
    const ids = users.map(user => user._id);
    const [minutes, memberships] = await Promise.all([
      TranscriptionMinuteWallet.find({ userId: { $in: ids } }).select("userId availableMinutes totalPurchasedMinutes totalSpentMinutes").lean(),
      Membership.find({ userId: { $in: ids } }).select("userId status planKey startsAt expiresAt").sort({ createdAt: -1 }).lean()
    ]);
    const minuteByUser = new Map(minutes.map(row => [String(row.userId), row]));
    const membershipByUser = new Map();
    for (const record of memberships) if (!membershipByUser.has(String(record.userId))) membershipByUser.set(String(record.userId), record);
    const data = users.map(user => ({
      id: String(user._id), firstName: user.firstName, lastName: user.lastName,
      fullName: [user.firstName, user.lastName].filter(Boolean).join(" "),
      username: user.username, email: user.email, phone: user.phone, profilePictureUrl: user.profilePictureUrl || null, status: user.status,
      service: user.selectedService || null,
      upline: user.referredBy ? { id: String(user.referredBy._id), username: user.referredBy.username, name: [user.referredBy.firstName, user.referredBy.lastName].filter(Boolean).join(" ") } : null,
      lastLoginAt: user.lastLoginAt || null, registeredAt: user.createdAt,
      minutes: minuteByUser.get(String(user._id)) || { availableMinutes: 0, totalPurchasedMinutes: 0, totalSpentMinutes: 0 },
      membership: membershipByUser.get(String(user._id)) || null
    }));
    return res.json({ success: true, data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error("Founder member directory failed:", error.message);
    return res.status(503).json({ success: false, message: "Member directory is temporarily unavailable." });
  }
});

router.get("/notification-subscriptions", async (req, res) => {
  try {
    const { page, limit, skip } = pageParams(req.query);
    const clauses = [];
    const role = clean(req.query.role, 30);
    const subscription = clean(req.query.subscription, 20);
    const query = clean(req.query.q, 120);
    const roles = User.schema.path("role")?.enumValues || ["user", "admin", "founder", "notes_operator"];
    if (roles.includes(role)) clauses.push({ role });
    if (subscription === "enabled") clauses.push({ "inAppNotificationSubscription.enabled": true });
    if (subscription === "disabled") clauses.push({ $and: [
      { "inAppNotificationSubscription.enabled": false },
      { "inAppNotificationSubscription.enabled": { $exists: true } }
    ] });
    if (subscription === "missing") {
      clauses.push({ $or: [
        { "inAppNotificationSubscription": null },
        { "inAppNotificationSubscription.enabled": { $exists: false } }
      ] });
    }
    if (query) {
      const regex = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      const search = { $or: [{ firstName: regex }, { lastName: regex }, { username: regex }, { email: regex }] };
      if (safeId(query)) search.$or.push({ _id: query });
      clauses.push(search);
    }
    const filter = clauses.length ? { $and: clauses } : {};
    const [accounts, total] = await Promise.all([
      User.find(filter).select("firstName lastName username email role status inAppNotificationSubscription createdAt").sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
      User.countDocuments(filter)
    ]);
    const data = accounts.map(account => ({
      id: String(account._id),
      firstName: account.firstName,
      lastName: account.lastName,
      name: [account.firstName, account.lastName].filter(Boolean).join(" ") || account.username || "Account",
      username: account.username,
      email: account.email,
      role: account.role,
      status: account.status,
      subscription: {
        enabled: account.inAppNotificationSubscription?.enabled === true,
        subscribedAt: account.inAppNotificationSubscription?.subscribedAt || null
      },
      createdAt: account.createdAt
    }));
    return res.json({ success: true, data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error("Founder notification subscription lookup failed:", error.message);
    return res.status(503).json({ success: false, message: "Account notification subscriptions are temporarily unavailable." });
  }
});

router.patch("/notification-subscriptions/:id/enable", csrfProtection, async (req, res) => {
  if (!safeId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid account ID." });
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const account = await User.findOne({ _id: req.params.id })
        .select("role inAppNotificationSubscription")
        .lean()
        .session(session);
      if (!account) {
        const error = new Error("Account not found.");
        error.statusCode = 404;
        throw error;
      }
      const before = account.inAppNotificationSubscription?.enabled === true;
      if (before) {
        result = {
          id: String(account._id), role: account.role,
          subscription: account.inAppNotificationSubscription,
          changed: false
        };
        return;
      }
      const subscribedAt = new Date();
      const update = await User.updateOne(
        { _id: account._id, "inAppNotificationSubscription.enabled": { $ne: true } },
        { $set: { "inAppNotificationSubscription.enabled": true, "inAppNotificationSubscription.subscribedAt": subscribedAt } },
        { session }
      );
      if (!update.matchedCount) {
        result = {
          id: String(account._id), role: account.role,
          subscription: { enabled: true, subscribedAt: account.inAppNotificationSubscription?.subscribedAt || null },
          changed: false
        };
        return;
      }
      await audit(req, {
        targetUserId: account._id,
        action: "account_notification_subscription.enable",
        reason: "Enabled the account's in-app notification subscription from Founder HQ.",
        before: { enabled: before },
        after: { enabled: true, subscribedAt },
        metadata: { targetRole: account.role }
      }, session);
      result = {
        id: String(account._id), role: account.role,
        subscription: { enabled: true, subscribedAt },
        changed: true
      };
    });
    return res.json({ success: true, account: result });
  } catch (error) {
    if (error.statusCode === 404) return res.status(404).json({ success: false, message: error.message });
    console.error("Founder notification subscription update failed:", error.message);
    return res.status(503).json({ success: false, message: "Account notification subscription could not be enabled." });
  } finally {
    await session.endSession();
  }
});

router.patch("/users/:id/status", csrfProtection, async (req, res) => {
  if (!safeId(req.params.id)) {
    return res.status(400).json({ success: false, message: "Invalid member ID." });
  }

  const status = req.body?.status;
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
  if (!["active", "suspended"].includes(status)) {
    return res.status(400).json({ success: false, message: "Status must be active or suspended." });
  }
  if (reason.length < 5 || reason.length > 500) {
    return res.status(400).json({ success: false, message: "Provide an audit reason between 5 and 500 characters." });
  }

  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const member = await User.findOne({ _id: req.params.id, role: "user" }).session(session);
      if (!member) {
        const error = new Error("Member not found.");
        error.statusCode = 404;
        throw error;
      }
      if (member.status === status) {
        const error = new Error(`Member account is already ${status}.`);
        error.statusCode = 409;
        throw error;
      }

      const previousStatus = member.status;
      const previousSessionVersion = Number(member.sessionVersion || 0);
      member.status = status;
      member.sessionVersion = previousSessionVersion + 1;
      await member.save({ session });
      await audit(req, {
        targetUserId: member._id,
        action: status === "suspended" ? "member.suspend" : "member.activate",
        reason,
        before: { status: previousStatus, sessionVersion: previousSessionVersion },
        after: { status, sessionVersion: member.sessionVersion }
      }, session);
      result = {
        id: String(member._id),
        status: member.status,
        sessionVersion: member.sessionVersion
      };
    });
    return res.json({
      success: true,
      message: status === "suspended" ? "Member account suspended." : "Member account reactivated.",
      member: result
    });
  } catch (error) {
    if (error.statusCode === 404 || error.statusCode === 409) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    console.error("Founder member status change failed:", error.message);
    return res.status(503).json({ success: false, message: "Member account status could not be changed." });
  } finally {
    await session.endSession();
  }
});

router.get("/users/:id", async (req, res) => {
  if (!safeId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid member ID." });
  try {
    const user = await User.findOne({ _id: req.params.id, role: "user" }).select("firstName lastName username email phone profilePictureUrl status selectedService referredBy lastLoginAt createdAt updatedAt").populate("referredBy", "firstName lastName username").lean();
    if (!user) return res.status(404).json({ success: false, message: "Member not found." });
    const [minuteWallet, downlines, activity, jobs, memberships, referralHistory] = await Promise.all([
      TranscriptionMinuteWallet.findOne({ userId: user._id }).lean(),
      User.find({ role: "user", referredBy: user._id }).select("firstName lastName username createdAt").sort({ createdAt: -1 }).limit(100).lean(),
      FounderAuditLog.find({ targetUserId: user._id }).sort({ createdAt: -1 }).limit(50).populate("actorUserId", "firstName lastName username").lean(),
      Promise.all([TranscriptionSubmission.countDocuments({ userId: user._id }), NotesSubmission.countDocuments({ userId: user._id }), DataEntrySubmission.countDocuments({ userId: user._id }), AcademicApplication.countDocuments({ userId: user._id })]),
      Membership.find({ userId: user._id }).sort({ createdAt: -1 }).limit(10).lean(),
      FounderReferralHistory.find({ memberId: user._id }).sort({ createdAt: -1 }).limit(50).populate("previousUplineId", "username firstName lastName").populate("newUplineId", "username firstName lastName").populate("changedByFounderId", "username firstName lastName").lean()
    ]);
    return res.json({ success: true, member: {
      id: String(user._id), firstName: user.firstName, lastName: user.lastName, username: user.username,
      email: user.email, phone: user.phone, profilePictureUrl: user.profilePictureUrl || null, status: user.status,
      selectedService: user.selectedService, registeredAt: user.createdAt, updatedAt: user.updatedAt, lastLoginAt: user.lastLoginAt,
      upline: user.referredBy || null, downlines, minutes: minuteWallet || { availableMinutes: 0, totalPurchasedMinutes: 0, totalSpentMinutes: 0 },
      jobRecords: { transcriptionSubmissions: jobs[0], noteSubmissions: jobs[1], dataEntrySubmissions: jobs[2], academicApplications: jobs[3] },
      memberships, founderActions: activity, referralHistory
    } });
  } catch (error) {
    console.error("Founder member inspection failed:", error.message);
    return res.status(503).json({ success: false, message: "Member profile is temporarily unavailable." });
  }
});

router.get("/minutes", async (req, res) => {
  try {
    const { page, limit, skip } = pageParams(req.query);
    const [rows, total, totals] = await Promise.all([
      TranscriptionMinuteWallet.find({}).sort({ updatedAt: -1 }).skip(skip).limit(limit).populate("userId", "firstName lastName username email status").lean(),
      TranscriptionMinuteWallet.countDocuments({}),
      TranscriptionMinuteWallet.aggregate([{ $group: { _id: null, available: { $sum: "$availableMinutes" }, purchased: { $sum: "$totalPurchasedMinutes" }, spent: { $sum: "$totalSpentMinutes" } } }])
    ]);
    return res.json({ success: true, totals: totals[0] || { available: 0, purchased: 0, spent: 0 }, data: rows, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error("Founder minute overview failed:", error.message);
    return res.status(503).json({ success: false, message: "Minute balances are temporarily unavailable." });
  }
});

router.get("/minutes/:userId/history", async (req, res) => {
  if (!safeId(req.params.userId)) return res.status(400).json({ success: false, message: "Invalid member ID." });
  try {
    const [transactions, changes] = await Promise.all([
      TranscriptionMinuteTransaction.find({ userId: req.params.userId }).sort({ createdAt: -1 }).limit(100).populate("createdByAdminId", "username firstName lastName").lean(),
      FounderAuditLog.find({ targetUserId: req.params.userId, action: "minutes.adjust" }).sort({ createdAt: -1 }).limit(100).populate("actorUserId", "username firstName lastName").lean()
    ]);
    return res.json({ success: true, transactions, adjustments: changes });
  } catch (error) {
    console.error("Founder minute history failed:", error.message);
    return res.status(503).json({ success: false, message: "Minute history is temporarily unavailable." });
  }
});

router.post("/minutes/:userId/adjust", csrfProtection, async (req, res) => {
  if (!safeId(req.params.userId)) return res.status(400).json({ success: false, message: "Invalid member ID." });
  const amount = req.body?.amount;
  const direction = req.body?.direction;
  const reason = clean(req.body?.reason, 1000);
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1000000 || !["credit", "debit"].includes(direction) || reason.length < 8) {
    return res.status(400).json({ success: false, message: "Provide a whole-minute amount, credit/debit direction, and a reason of at least 8 characters." });
  }
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const member = await User.findOne({ _id: req.params.userId, role: "user" }).select("_id").session(session);
      if (!member) { const error = new Error("MEMBER_NOT_FOUND"); error.code = "MEMBER_NOT_FOUND"; throw error; }
      const wallet = await TranscriptionMinuteWallet.findOne({ userId: member._id }).session(session);
      if (!wallet) { const error = new Error("MINUTE_WALLET_NOT_FOUND"); error.code = "MINUTE_WALLET_NOT_FOUND"; throw error; }
      const before = wallet.availableMinutes;
      const delta = direction === "credit" ? amount : -amount;
      const after = before + delta;
      if (!Number.isSafeInteger(before) || before < 0 || !Number.isSafeInteger(after) || after < 0) { const error = new Error("INVALID_BALANCE"); error.code = "INVALID_BALANCE"; throw error; }
      const updated = await TranscriptionMinuteWallet.findOneAndUpdate(
        { _id: wallet._id, userId: member._id, availableMinutes: before },
        { $inc: { availableMinutes: delta } },
        { returnDocument: "after", runValidators: true, session }
      );
      if (!updated) { const error = new Error("BALANCE_CONFLICT"); error.code = "BALANCE_CONFLICT"; throw error; }
      await TranscriptionMinuteTransaction.create([{
        userId: member._id, walletId: wallet._id, type: "admin_adjustment", minutes: amount,
        reference: `FOUNDER-MINUTE-${crypto.randomUUID()}`, description: `Founder ${direction}: ${reason}`
      }], { session });
      await audit(req, { action: "minutes.adjust", targetUserId: member._id, reason,
        before: { availableMinutes: before }, after: { availableMinutes: after, direction, amount } }, session);
      result = { userId: String(member._id), previousBalance: before, newBalance: after, direction, amount };
    });
    return res.json({ success: true, adjustment: result });
  } catch (error) {
    const status = error.code === "MEMBER_NOT_FOUND" ? 404 : error.code === "MINUTE_WALLET_NOT_FOUND" ? 409 : error.code === "INVALID_BALANCE" ? 400 : error.code === "BALANCE_CONFLICT" ? 409 : 503;
    if (status === 503) console.error("Founder minute adjustment transaction failed:", error.message);
    return res.status(status).json({ success: false, message: status === 503 ? "Minute adjustment could not be safely completed. No change was applied." : error.code === "MEMBER_NOT_FOUND" ? "Member not found." : error.code === "MINUTE_WALLET_NOT_FOUND" ? "This member does not have an existing minute wallet." : error.code === "BALANCE_CONFLICT" ? "The balance changed; refresh and try again." : "Adjustment would produce an invalid balance." });
  } finally {
    await session.endSession();
  }
});

router.get("/uplines", async (req, res) => {
  try {
    const q = clean(req.query.q, 100);
    const filter = { role: "user" };
    if (q) {
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      const matching = await User.find({ role: "user", $or: [{ username: regex }, { email: regex }, { firstName: regex }, { lastName: regex }] }).select("_id").limit(200).lean();
      filter.$or = [{ referredBy: { $in: matching.map(user => user._id) } }, { _id: { $in: matching.map(user => user._id) } }];
    }
    const members = await User.find(filter).select("firstName lastName username email referredBy createdAt").populate("referredBy", "firstName lastName username").sort({ createdAt: -1 }).limit(500).lean();
    const downlineCounts = await User.aggregate([{ $match: { role: "user", referredBy: { $ne: null } } }, { $group: { _id: "$referredBy", count: { $sum: 1 } } }]);
    const counts = new Map(downlineCounts.map(row => [String(row._id), row.count]));
    return res.json({ success: true, data: members.map(user => ({ id: String(user._id), name: [user.firstName, user.lastName].filter(Boolean).join(" "), username: user.username, email: user.email, upline: user.referredBy || null, downlineCount: Number(counts.get(String(user._id)) || 0), registeredAt: user.createdAt })) });
  } catch (error) {
    console.error("Founder referral intelligence failed:", error.message);
    return res.status(503).json({ success: false, message: "Referral data is temporarily unavailable." });
  }
});

router.post("/uplines/:memberId", csrfProtection, async (req, res) => {
  if (!safeId(req.params.memberId) || (req.body?.uplineId != null && !safeId(req.body.uplineId))) return res.status(400).json({ success: false, message: "Invalid member ID or upline ID." });
  const newUplineId = req.body?.uplineId || null;
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const member = await User.findOne({ _id: req.params.memberId, role: "user" }).select("_id referredBy").session(session);
      if (!member) { const error = new Error("MEMBER_NOT_FOUND"); error.code = error.message; throw error; }
      if (newUplineId && String(newUplineId) === String(member._id)) { const error = new Error("SELF_REFERRAL"); error.code = error.message; throw error; }
      if (newUplineId) {
        const parent = await User.findOne({ _id: newUplineId, role: "user" }).select("_id referredBy").session(session);
        if (!parent) { const error = new Error("UPLINE_NOT_FOUND"); error.code = error.message; throw error; }
        let cursor = parent;
        const seen = new Set();
        for (let depth = 0; cursor && depth < 1000; depth++) {
          const cursorId = String(cursor._id);
          if (cursorId === String(member._id) || seen.has(cursorId)) { const error = new Error("REFERRAL_LOOP"); error.code = error.message; throw error; }
          seen.add(cursorId);
          cursor = cursor.referredBy ? await User.findById(cursor.referredBy).select("_id referredBy").session(session) : null;
        }
        if (cursor) { const error = new Error("REFERRAL_DEPTH"); error.code = error.message; throw error; }
      }
      const previousUplineId = member.referredBy || null;
      if (String(previousUplineId || "") === String(newUplineId || "")) { const error = new Error("NO_CHANGE"); error.code = error.message; throw error; }
      const updated = await User.findOneAndUpdate(
        { _id: member._id, role: "user", referredBy: previousUplineId },
        { $set: { referredBy: newUplineId } },
        { returnDocument: "after", session }
      );
      if (!updated) { const error = new Error("REFERRAL_CONFLICT"); error.code = error.message; throw error; }
      await FounderReferralHistory.create([{ memberId: member._id, previousUplineId, newUplineId, changedByFounderId: req.user._id }], { session });
      await audit(req, { action: "upline.adjust", targetUserId: member._id, before: { uplineId: previousUplineId }, after: { uplineId: newUplineId } }, session);
      result = { memberId: String(member._id), previousUplineId: previousUplineId ? String(previousUplineId) : null, newUplineId: newUplineId ? String(newUplineId) : null };
    });
    return res.json({ success: true, relationship: result });
  } catch (error) {
    const status = error.code === "MEMBER_NOT_FOUND" || error.code === "UPLINE_NOT_FOUND" ? 404 : ["SELF_REFERRAL", "REFERRAL_LOOP", "REFERRAL_DEPTH", "NO_CHANGE"].includes(error.code) ? 400 : error.code === "REFERRAL_CONFLICT" ? 409 : 503;
    if (status === 503) console.error("Founder upline change transaction failed:", error.message);
    return res.status(status).json({ success: false, message: status === 503 ? "Upline change could not be safely completed. No change was applied." : error.code === "MEMBER_NOT_FOUND" ? "Member not found." : error.code === "UPLINE_NOT_FOUND" ? "Upline member not found." : error.code === "SELF_REFERRAL" ? "A member cannot refer themselves." : error.code === "REFERRAL_LOOP" || error.code === "REFERRAL_DEPTH" ? "That change would create or preserve a referral loop." : error.code === "NO_CHANGE" ? "The member already has that upline." : "The referral relationship changed; refresh and try again." });
  } finally {
    await session.endSession();
  }
});

router.get("/wallets", async (_req, res) => {
  try {
    const data = await Promise.all(moneyWallets.map(async service => {
      const [totals] = await service.model.aggregate([{ $group: { _id: null, availableCents: { $sum: `$${service.balanceField}` }, pendingCents: service.pendingField ? { $sum: `$${service.pendingField}` } : { $sum: { $literal: 0 } }, walletCount: { $sum: 1 } } }]);
      return { service: service.name, currency: "USD", availableCents: Number(totals?.availableCents || 0), pendingCents: Number(totals?.pendingCents || 0), walletCount: Number(totals?.walletCount || 0) };
    }));
    return res.json({ success: true, permission: "read-only", data });
  } catch (error) {
    console.error("Founder wallet overview failed:", error.message);
    return res.status(503).json({ success: false, message: "Wallet observatory is temporarily unavailable." });
  }
});

router.get("/wallets/:userId/transactions", async (req, res) => {
  if (!safeId(req.params.userId)) return res.status(400).json({ success: false, message: "Invalid member ID." });
  try {
    const results = await Promise.all(moneyWallets.map(async service => ({
      service: service.name,
      rows: await service.transactionModel.find({ userId: req.params.userId }).sort({ createdAt: -1 }).limit(100).lean()
    })));
    const transactions = results.flatMap(result => result.rows.map(row => ({
      id: String(row._id), service: result.service, type: row.type, status: row.status || "recorded",
      amountCents: row.amountCents ?? 0, currency: row.currency || "USD", reference: row.reference || null,
      description: row.description || "", createdAt: row.createdAt
    }))).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 200);
    return res.json({ success: true, permission: "read-only", transactions });
  } catch (error) {
    console.error("Founder wallet history failed:", error.message);
    return res.status(503).json({ success: false, message: "Wallet transaction history is temporarily unavailable." });
  }
});

router.get("/transcription/rotation-worker", async (_req, res) => {
  try {
    const settings = await TranscriptionSettings.findOne({ key: "transcription" })
      .select("rotationWorkerEnabled")
      .lean();
    return res.json({ success: true, enabled: settings?.rotationWorkerEnabled !== false });
  } catch (error) {
    console.error("Founder could not read transcription rotation state:", error.message);
    return res.status(503).json({ success: false, message: "Could not load the rotation worker state." });
  }
});

router.put("/transcription/rotation-worker", csrfProtection, async (req, res) => {
  const enabled = req.body?.enabled;
  if (typeof enabled !== "boolean") {
    return res.status(400).json({ success: false, message: "The enabled field must be true or false." });
  }

  let activationAttempted = false;
  try {
    const previous = await TranscriptionSettings.findOne({ key: "transcription" })
      .select("rotationWorkerEnabled")
      .lean();
    const previousEnabled = previous?.rotationWorkerEnabled !== false;

    await TranscriptionSettings.findOneAndUpdate(
      { key: "transcription" },
      { $set: { rotationWorkerEnabled: enabled, updatedBy: req.user._id } },
      { returnDocument: "after", upsert: true, setDefaultsOnInsert: true, runValidators: true }
    );

    if (enabled) {
      activationAttempted = true;
      await transcriptionRotationWorker.setTranscriptionJobRotationWorkerEnabled(true);
    } else {
      await transcriptionRotationWorker.setTranscriptionJobRotationWorkerEnabled(false);
    }

    const restoration = enabled ? { restoredCount: 0 } : await transcriptionRotationWorker.restoreRotationArchivedJobs();
    await audit(req, {
      action: "transcription.rotation-worker.update",
      reason: enabled ? "Activated transcription job rotation" : "Deactivated transcription job rotation",
      before: { enabled: previousEnabled },
      after: { enabled },
      metadata: { restoredCount: restoration.restoredCount }
    });

    return res.json({
      success: true,
      enabled,
      restoredCount: restoration.restoredCount,
      message: enabled
        ? "Job rotation activated."
        : `Job rotation deactivated. ${restoration.restoredCount} rotation-archived job(s) restored.`
    });
  } catch (error) {
    console.error("Founder could not update transcription rotation state:", error.message);
    if (enabled && activationAttempted) {
      try {
        await transcriptionRotationWorker.setTranscriptionJobRotationWorkerEnabled(false);
        await TranscriptionSettings.findOneAndUpdate(
          { key: "transcription" },
          { $set: { rotationWorkerEnabled: false } },
          { returnDocument: "after", runValidators: true }
        );
      } catch (rollbackError) {
        console.error("Founder rotation activation rollback failed:", rollbackError.message);
      }
    }
    return res.status(503).json({
      success: false,
      message: enabled
        ? "Could not activate job rotation."
        : "Rotation is disabled, but restoring archived jobs failed. Retry deactivation to finish restoration."
    });
  }
});

router.get("/jobs", async (req, res) => {
  try {
    const { page, limit, skip } = pageParams(req.query);
    const services = [
      ["transcription", TranscriptionJob, "assignedUserId", TranscriptionSubmission, "jobId"],
      ["academic-writing", AcademicJob, null, AcademicApplication, "jobId"],
      ["note-taking", NotesTask, "assignedUserId", NotesSubmission, "taskId"],
      ["data-entry", DataEntryOrder, "assignedUserId", DataEntrySubmission, "orderId"]
    ];
    const requestedService = clean(req.query.service, 40);
    const activeServices = services.filter(service => !requestedService || service[0] === requestedService);
    const rows = await Promise.all(activeServices.map(async ([service, Model, assignee, Submission, foreignField]) => {
      const filter = {};
      if (req.query.status) filter.status = clean(req.query.status, 40);
      const jobs = await Model.find(filter).sort({ createdAt: -1 }).limit(200).populate(assignee || "createdBy", assignee ? "firstName lastName username email" : "firstName lastName username").lean();
      const jobIds = jobs.map(job => job._id);
      const [submissions, submissionCounts] = jobIds.length ? await Promise.all([
        Submission.find({ [foreignField]: { $in: jobIds } }).sort({ createdAt: -1 }).limit(2000).select("status submittedAt createdAt reviewedAt reviewNote reviewNotes revisionCount userId reviewedBy reviewedByAdminId jobId taskId orderId").populate("userId", "firstName lastName username email").lean(),
        Submission.aggregate([
          { $match: { [foreignField]: { $in: jobIds } } },
          { $group: { _id: `$${foreignField}`, count: { $sum: 1 } } }
        ])
      ]) : [[], []];
      const countByJob = new Map(submissionCounts.map(row => [String(row._id), row.count]));
      const byJob = new Map();
      for (const submission of submissions) {
        const key = String(submission[foreignField]);
        const grouped = byJob.get(key) || [];
        if (grouped.length < 10) grouped.push(submission);
        byJob.set(key, grouped);
      }
      return jobs.map(job => {
        const jobSubmissions = byJob.get(String(job._id)) || [];
        const assignedUser = assignee ? job[assignee] : null;
        return { id: String(job._id), service, title: job.title, status: job.status, assignedMember: assignedUser || null,
          createdAt: job.createdAt, deadline: job.deadline || job.dueAt || job.assignmentExpiresAt || null,
          submissionCount: Number(countByJob.get(String(job._id)) || 0), submissions: jobSubmissions };
      });
    }));
    let data = rows.flat().sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    if (req.query.memberId && safeId(req.query.memberId)) data = data.filter(job => String(job.assignedMember?._id || "") === req.query.memberId || job.submissions.some(row => String(row.userId?._id || "") === req.query.memberId));
    const total = data.length;
    return res.json({ success: true, data: data.slice(skip, skip + limit), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error("Founder job intelligence failed:", error.message);
    return res.status(503).json({ success: false, message: "Job intelligence is temporarily unavailable." });
  }
});

router.get("/activities", async (req, res) => {
  try {
    const { page, limit, skip } = pageParams(req.query);
    const filter = {};
    if (safeId(req.query.userId)) filter.userId = req.query.userId;
    if (req.query.from || req.query.to) {
      filter.createdAt = {};
      if (req.query.from && !Number.isNaN(Date.parse(req.query.from))) filter.createdAt.$gte = new Date(req.query.from);
      if (req.query.to && !Number.isNaN(Date.parse(req.query.to))) filter.createdAt.$lte = new Date(req.query.to);
    }
    const securityFilter = { ...filter };
    if (safeId(req.query.userId)) securityFilter.$or = [{ userId: req.query.userId }, { actorUserId: req.query.userId }, { targetUserId: req.query.userId }];
    const auditFilter = {};
    if (safeId(req.query.userId)) auditFilter.$or = [{ actorUserId: req.query.userId }, { targetUserId: req.query.userId }];
    if (filter.createdAt) auditFilter.createdAt = filter.createdAt;
    const [security, founderActions] = await Promise.all([
      SecurityEvent.find(securityFilter).sort({ createdAt: -1 }).limit(500).populate("userId", "username firstName lastName").populate("actorUserId", "username firstName lastName").populate("targetUserId", "username firstName lastName").populate("deviceId", "deviceLabel manufacturer deviceModel platform browser").lean(),
      FounderAuditLog.find(auditFilter).sort({ createdAt: -1 }).limit(500).populate("actorUserId", "username firstName lastName").populate("targetUserId", "username firstName lastName").lean()
    ]);
    let data = [
      ...security.map(row => ({ category: "security", action: row.eventType, description: activityDescription(row), actor: publicUser(row.actorUserId || row.userId), target: publicUser(row.targetUserId), createdAt: row.createdAt, outcome: row.outcome })),
      ...founderActions.map(row => ({ category: "founder", action: row.action, description: row.action.startsWith("device-transfer.") ? transferAuditDescription(row) : (hasObjectId(row.reason) ? row.action : row.reason), actor: publicUser(row.actorUserId), target: publicUser(row.targetUserId), createdAt: row.createdAt }))
    ];
    if (req.query.q) {
      const q = clean(req.query.q, 120).toLowerCase();
      data = data.filter(row => `${row.action || ""} ${row.description || ""} ${row.actor?.username || ""}`.toLowerCase().includes(q));
    }
    data.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const total = data.length;
    return res.json({ success: true, data: data.slice(skip, skip + limit), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error("Founder activity center failed:", error.message);
    return res.status(503).json({ success: false, message: "Activity records are temporarily unavailable." });
  }
});

router.get("/announcements", async (_req, res) => {
  try {
    const data = await PlatformAnnouncement.find({}).sort({ createdAt: -1 }).limit(100).populate("createdBy", "firstName lastName username").lean();
    return res.json({ success: true, data });
  } catch (error) {
    console.error("Founder announcement archive failed:", error.message);
    return res.status(503).json({ success: false, message: "Announcement archive is temporarily unavailable." });
  }
});

router.post("/announcements", csrfProtection, async (req, res) => {
  const title = clean(req.body?.title, 120);
  const message = clean(req.body?.message, 5000);
  const startsAt = req.body?.startsAt ? new Date(req.body.startsAt) : new Date();
  const status = req.body?.status === "draft" ? "draft" : "published";
  if (title.length < 3 || message.length < 10 || Number.isNaN(startsAt.getTime())) return res.status(400).json({ success: false, message: "Provide an announcement title, message, and valid start date." });
  try {
    const announcement = await PlatformAnnouncement.create({ title, message, status, startsAt, createdBy: req.user._id });
    await audit(req, { action: "announcement.create", reason: title, metadata: { announcementId: String(announcement._id), status } });
    return res.status(201).json({ success: true, announcement });
  } catch (error) {
    console.error("Founder announcement publish failed:", error.message);
    return res.status(503).json({ success: false, message: "Announcement could not be saved." });
  }
});

router.delete("/announcements/:announcementId", csrfProtection, async (req, res) => {
  if (!safeId(req.params.announcementId)) {
    return res.status(400).json({ success: false, message: "Invalid announcement ID." });
  }

  try {
    const announcement = await PlatformAnnouncement.findByIdAndUpdate(
      req.params.announcementId,
      { $set: { status: "archived", updatedBy: req.user._id } },
      { returnDocument: "after" }
    );
    if (!announcement) {
      return res.status(404).json({ success: false, message: "Announcement not found." });
    }

    await audit(req, {
      action: "announcement.archive",
      reason: announcement.title,
      metadata: { announcementId: String(announcement._id), status: "archived" }
    });
    return res.json({ success: true, announcement });
  } catch (error) {
    console.error("Founder announcement archive failed:", error.message);
    return res.status(503).json({ success: false, message: "Announcement could not be deleted." });
  }
});

router.get("/audit", async (req, res) => {
  try {
    const { page, limit, skip } = pageParams(req.query);
    const filter = {};
    if (req.query.action) filter.action = clean(req.query.action, 100);
    if (safeId(req.query.userId)) filter.$or = [{ actorUserId: req.query.userId }, { targetUserId: req.query.userId }];
    const [records, total] = await Promise.all([
      FounderAuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate("actorUserId", "firstName lastName username email").populate("targetUserId", "firstName lastName username email").lean(),
      FounderAuditLog.countDocuments(filter)
    ]);
    const data = records.map(row => {
      if (!String(row.action || "").startsWith("device-transfer.")) return {
        action: row.action,
        reason: hasObjectId(row.reason) ? row.action : row.reason,
        actor: publicUser(row.actorUserId),
        target: publicUser(row.targetUserId),
        createdAt: row.createdAt
      };
      return {
        action: row.action,
        reason: transferAuditDescription(row),
        actor: publicUser(row.actorUserId),
        target: publicUser(row.targetUserId),
        createdAt: row.createdAt,
        before: row.before ? { status: row.before.status || null } : null,
        after: row.after ? { status: row.after.status || null } : null,
        metadata: {
          account: row.metadata?.accountLabel || accountDisplayName(row.targetUserId),
          oldDevice: row.metadata?.oldDeviceLabel || "previous device",
          proposedDevice: row.metadata?.proposedDeviceLabel || "proposed device",
          reviewedAt: row.metadata?.reviewedAt || row.createdAt
        }
      };
    });
    return res.json({ success: true, data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error("Founder audit query failed:", error.message);
    return res.status(503).json({ success: false, message: "Founder audit records are temporarily unavailable." });
  }
});

router.get("/security/sessions", async (req, res) => {
  try {
    const sessions = await FounderSession.find({ founderId: req.user._id })
      .sort({ createdAt: -1 }).limit(100)
      .select("createdAt lastSeenAt expiresAt revokedAt revokedReason ipAddress userAgent")
      .lean();
    return res.json({
      success: true,
      sessions: sessions.map(({ expiresAt, ...session }) => ({ ...session, expiresAt: null }))
    });
  } catch (error) {
    console.error("Founder session history query failed:", error.message);
    return res.status(503).json({ success: false, message: "Founder session history is temporarily unavailable." });
  }
});

module.exports = router;