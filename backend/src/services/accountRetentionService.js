"use strict";

const User = require("../models/User");
const Membership = require("../models/Membership");
const MembershipPurchase = require("../models/MembershipPurchase");
const Wallet = require("../models/Wallet");
const Withdrawal = require("../models/Withdrawal");
const Deposit = require("../models/Deposit");
const Commission = require("../models/Commission");
const TranscriptionWallet = require("../models/TranscriptionWallet");
const NotesWallet = require("../models/NotesWallet");
const MarketingWallet = require("../models/MarketingWallet");
const DataEntryBidWallet = require("../models/DataEntryBidWallet");
const NotesPointsWallet = require("../models/NotesPointsWallet");
const TranscriptionMinuteWallet = require("../models/TranscriptionMinuteWallet");
const TranscriptionWithdrawal = require("../models/TranscriptionWithdrawal");
const NotesWithdrawal = require("../models/NotesWithdrawal");
const DataEntryWithdrawal = require("../models/DataEntryWithdrawal");
const { sendRetentionEmail } = require("./accountRetentionEmailService");
const { createAccountNotification } = require("./notificationService");

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH_SIZE = 100;
const RETENTION_EMAIL_RETRY_DELAYS_MS = [5 * 60 * 1000, 15 * 60 * 1000, 30 * 60 * 1000, 60 * 60 * 1000];
const EMAIL_LOCK_TIMEOUT_MS = 15 * 60 * 1000;

function retentionEmailRetryDelay(attempt) {
  return RETENTION_EMAIL_RETRY_DELAYS_MS[Math.min(Math.max(Number(attempt || 1) - 1, 0), RETENTION_EMAIL_RETRY_DELAYS_MS.length - 1)];
}

function logStructured(logger, level, event, fields) {
  if (typeof logger?.[level] === "function") logger[level](JSON.stringify({ event, ...fields }));
}

function createAccountRetentionService(deps = {}) {
  const models = {
    User: deps.User || User,
    Membership: deps.Membership || Membership,
    Purchase: deps.Purchase || MembershipPurchase,
    Wallet: deps.Wallet || Wallet,
    Withdrawal: deps.Withdrawal || Withdrawal,
    Deposit: deps.Deposit || Deposit,
    Commission: deps.Commission || Commission,
    TranscriptionWallet: deps.TranscriptionWallet || TranscriptionWallet,
    NotesWallet: deps.NotesWallet || NotesWallet,
    MarketingWallet: deps.MarketingWallet || MarketingWallet,
    DataEntryBidWallet: deps.DataEntryBidWallet || DataEntryBidWallet,
    NotesPointsWallet: deps.NotesPointsWallet || NotesPointsWallet,
    TranscriptionMinuteWallet: deps.TranscriptionMinuteWallet || TranscriptionMinuteWallet,
    TranscriptionWithdrawal: deps.TranscriptionWithdrawal || TranscriptionWithdrawal,
    NotesWithdrawal: deps.NotesWithdrawal || NotesWithdrawal,
    DataEntryWithdrawal: deps.DataEntryWithdrawal || DataEntryWithdrawal
  };
  const deliver = deps.sendEmail || sendRetentionEmail;
  const notify = deps.createNotification || createAccountNotification;
  const logger = deps.logger || console;

  async function hasActiveMembership(userId, now) {
    return Boolean(await models.Membership.exists({
      userId,
      status: "active",
      startsAt: { $lte: now },
      expiresAt: { $gt: now }
    }));
  }

  async function hasUnresolvedObligations(userId) {
    const [wallet, transcriptionWallet, notesWallet, marketingWallet, bidsWallet, pointsWallet, minutesWallet, pendingPurchase, pendingDeposit, openWithdrawal, openTranscriptionWithdrawal, openNotesWithdrawal, openDataEntryWithdrawal, pendingCommission] = await Promise.all([
      models.Wallet.findOne({ userId }).select("availableBalanceCents pendingEarningsCents").lean(),
      models.TranscriptionWallet.findOne({ userId }).select("availableBalanceCents pendingEarningsCents").lean(),
      models.NotesWallet.findOne({ userId }).select("availableBalanceCents reservedBalanceCents").lean(),
      models.MarketingWallet.findOne({ userId }).select("balanceCents").lean(),
      models.DataEntryBidWallet.findOne({ userId }).select("balanceBids").lean(),
      models.NotesPointsWallet.findOne({ userId }).select("balancePoints").lean(),
      models.TranscriptionMinuteWallet.findOne({ userId }).select("availableMinutes").lean(),
      models.Purchase.exists({ purchaserUserId: userId, paymentStatus: { $in: ["pending", "verification_required"] }, membershipId: null }),
      models.Deposit.exists({ userId, status: "pending" }),
      models.Withdrawal.exists({ userId, status: { $in: ["pending_review", "approved", "processing", "reconciliation_required"] } }),
      models.TranscriptionWithdrawal.exists({ userId, status: "pending_review" }),
      models.NotesWithdrawal.exists({ userId, status: { $in: ["pending_review", "approved", "processing", "reconciliation_required"] } }),
      models.DataEntryWithdrawal.exists({ userId, status: { $in: ["pending_review", "approved", "processing", "reconciliation_required"] } }),
      models.Commission.exists({ beneficiaryUserId: userId, status: "pending" })
    ]);
    return Boolean(
      pendingPurchase || pendingDeposit || openWithdrawal || openTranscriptionWithdrawal || openNotesWithdrawal || openDataEntryWithdrawal || pendingCommission ||
      [wallet, transcriptionWallet].some(item => item && ((item.availableBalanceCents || 0) > 0 || (item.pendingEarningsCents || 0) > 0)) ||
      (notesWallet && ((notesWallet.availableBalanceCents || 0) > 0 || (notesWallet.reservedBalanceCents || 0) > 0)) ||
      (marketingWallet && (marketingWallet.balanceCents || 0) > 0) || (bidsWallet && (bidsWallet.balanceBids || 0) > 0) ||
      (pointsWallet && (pointsWallet.balancePoints || 0) > 0) || (minutesWallet && (minutesWallet.availableMinutes || 0) > 0)
    );
  }

  async function cancelForMembership(user, now) {
    const reason = "active_membership";
    await models.User.updateOne(
      { _id: user._id, "retention.eligible": { $ne: false }, deletedAt: null },
      { $set: {
        "retention.eligible": false,
        "retention.warningStatus": user.retention?.warningStatus === "sent" ? "sent" : "cancelled",
        "retention.finalStatus": "cancelled",
        "retention.cancelledAt": now,
        "retention.cancellationReason": reason
      } }
    );
  }

  async function sendEmailMilestone(user, kind, now) {
    const path = kind === "warning" ? "warning" : "final";
    const sentPath = `retention.${path}DeliveredAt`;
    const attemptsPath = `retention.${path}Attempts`;
    const statusPath = `retention.${path}Status`;
    const claimedPath = `retention.${path}ClaimedAt`;
    const lastAttemptPath = `retention.${path}LastAttemptAt`;
    const nextRetryPath = `retention.${path}NextRetryAt`;
    const resendMessageIdPath = `retention.${path}ResendMessageId`;
    const retryablePath = `retention.${path}Retryable`;
    const reviewRequiredPath = `retention.${path}ReviewRequiredAt`;
    const currentStatus = user.retention?.[`${path}Status`] || "pending";
    const currentRetryable = user.retention?.[`${path}Retryable`] !== false;
    const currentNextRetryAt = user.retention?.[`${path}NextRetryAt`];
    const currentAttempts = Number(user.retention?.[`${path}Attempts`] || 0);
    const staleLock = new Date(now.getTime() - EMAIL_LOCK_TIMEOUT_MS);

    if (user.retention?.[`${path}DeliveredAt`]) return true;
    if (currentNextRetryAt && new Date(currentNextRetryAt).getTime() > now.getTime() && currentStatus !== "sending") return false;
    if (currentStatus === "failed" && !currentRetryable) return false;
    if (!["pending", "failed", "sending"].includes(currentStatus)) return false;

    const lock = await models.User.updateOne(
      {
        _id: user._id,
        status: "active",
        "retention.eligible": { $ne: false },
        [sentPath]: null,
        [statusPath]: { $in: ["pending", "failed", "sending"] },
        $or: [
          { [retryablePath]: { $ne: false } },
          { [statusPath]: "pending" },
          { [statusPath]: "sending", [claimedPath]: { $lte: staleLock } }
        ],
        $and: [
          { $or: [{ [nextRetryPath]: null }, { [nextRetryPath]: { $lte: now } }, { [statusPath]: "sending" }] },
          { $or: [{ [claimedPath]: null }, { [claimedPath]: { $lte: staleLock } }] }
        ]
      },
      { $set: { [statusPath]: "sending", [claimedPath]: now, [lastAttemptPath]: now }, $inc: { [attemptsPath]: 1 } }
    );
    if (lock.modifiedCount !== 1) return false;

    const attempt = currentAttempts + 1;
    logStructured(logger, "info", "retention_email_retry_attempt", { accountId: String(user._id), notificationType: kind, attempt, previousStatus: currentStatus });
    try {
      const result = await deliver({ kind, user, deletionDate: user.retention?.scheduledDeletionAt || new Date(user.createdAt.getTime() + 45 * DAY_MS) });
      if (!(result === true || result?.accepted === true)) {
        const error = new Error("Retention email provider did not confirm acceptance.");
        error.retryable = true;
        throw error;
      }
      await models.User.updateOne(
        { _id: user._id, [sentPath]: null, [statusPath]: "sending", [claimedPath]: now },
        { $set: { [sentPath]: now, [statusPath]: "sent", [claimedPath]: null, [nextRetryPath]: null, [retryablePath]: true, [reviewRequiredPath]: null, [`retention.${path}LastError`]: "", [resendMessageIdPath]: result?.messageId || null } }
      );
      logStructured(logger, "info", "retention_email_delivered", { accountId: String(user._id), notificationType: kind, attempt, resendMessageId: result?.messageId || null });
      return true;
    } catch (error) {
      const retryable = error?.retryable !== false;
      const configurationMissing = Boolean(error?.configuration || error?.code === "RETENTION_EMAIL_CONFIGURATION_MISSING");
      const nextRetryAt = new Date(now.getTime() + retentionEmailRetryDelay(attempt));
      try {
        await models.User.updateOne(
          { _id: user._id, [sentPath]: null, [statusPath]: "sending", [claimedPath]: now },
          { $set: { [statusPath]: configurationMissing ? "pending" : "failed", [claimedPath]: null, [lastAttemptPath]: now, [nextRetryPath]: nextRetryAt, [retryablePath]: retryable, [reviewRequiredPath]: retryable ? null : now, [`retention.${path}LastError`]: String(error.message || error).slice(0, 500) } }
        );
      } catch (persistenceError) {
        logger.error("Account retention email status update failed:", String(user._id), kind, persistenceError.message);
      }
      logStructured(logger, retryable ? "warn" : "error", retryable ? "retention_email_retry_scheduled" : "retention_email_review_required", { accountId: String(user._id), notificationType: kind, attempt, retryable, configurationMissing, nextRetryAt: nextRetryAt.toISOString(), reason: String(error.message || error).slice(0, 500) });
      return false;
    }
  }

  function notificationContent(user, kind) {
    const deletionDate = user.retention?.scheduledDeletionAt || new Date(user.createdAt.getTime() + 45 * DAY_MS);
    const deletion = new Date(deletionDate).toISOString().slice(0, 10);
    const name = `${user.firstName || ""} ${user.lastName || ""}`.trim() || "there";
    if (kind === "final") {
      return {
        title: "Final Account Retention Notice.",
        body: `Dear ${name}, your account has reached the 45-day inactive-membership retention deadline, and the retention process is being executed. This notice is issued before deactivation and anonymization; your account has not yet been deactivated. Active memberships and unresolved financial obligations or protected balances exclude accounts from deactivation. Scheduled deactivation and anonymization date: ${deletion}.`,
        priority: "critical"
      };
    }
    return {
      title: "Important: Your Account Is Scheduled for Deletion.",
      body: `Dear ${name}, your account is scheduled for deactivation and anonymization on ${deletion}, 45 days after registration, if you do not obtain an eligible active membership before then. Activating an eligible membership before the deadline prevents the retention process. Accounts with unresolved financial obligations or protected balances are excluded from deactivation until those obligations are resolved.`,
      priority: "high"
    };
  }

  async function sendNotificationMilestone(user, kind, now) {
    const statusPath = `retention.${kind}NotificationStatus`;
    const sentPath = `retention.${kind}NotificationDeliveredAt`;
    const attemptsPath = `retention.${kind}NotificationAttempts`;
    const claimedPath = `retention.${kind}NotificationClaimedAt`;
    const lock = await models.User.updateOne(
      {
        _id: user._id,
        status: "active",
        "retention.eligible": { $ne: false },
        [sentPath]: null,
        $or: [
          { [claimedPath]: null },
          { [claimedPath]: { $lt: new Date(now.getTime() - 15 * 60 * 1000) } }
        ]
      },
      { $set: { [statusPath]: "sending", [claimedPath]: now }, $inc: { [attemptsPath]: 1 } }
    );
    if (lock.modifiedCount !== 1) return false;

    try {
      const content = notificationContent(user, kind);
      const eventId = `account-retention:${String(user._id)}:${kind}`;
      await notify({
        recipientId: user._id,
        type: "account_retention",
        title: content.title,
        body: content.body,
        category: "account",
        url: "/dashboard/membership",
        eventId,
        dedupeKey: eventId,
        priority: content.priority,
        metadata: {
          event: kind === "warning" ? "account_retention_warning" : "account_retention_final",
          retentionMilestone: kind,
          scheduledDeactivationAt: new Date(user.retention?.scheduledDeletionAt || new Date(user.createdAt.getTime() + 45 * DAY_MS)).toISOString(),
          accountStatusAtNotification: user.status,
          retentionEligible: user.retention?.eligible !== false
        }
      });
      await models.User.updateOne(
        { _id: user._id, [sentPath]: null, [claimedPath]: now },
        { $set: { [sentPath]: now, [statusPath]: "sent", [`retention.${kind}NotificationLastError`]: "" } }
      );
      return true;
    } catch (error) {
      try {
        await models.User.updateOne(
          { _id: user._id, [sentPath]: null, [claimedPath]: now },
          { $set: { [statusPath]: "failed", [`retention.${kind}NotificationLastError`]: String(error.message || error).slice(0, 500) } }
        );
      } catch (persistenceError) {
        logger.error("Account retention notification status update failed:", String(user._id), kind, persistenceError.message);
      }
      logger.error("Account retention notification creation failed:", String(user._id), kind, error.message);
      return false;
    }
  }

  async function sendMilestone(user, kind, now) {
    const emailDelivered = Boolean(user.retention?.[`${kind}DeliveredAt`]);
    const notificationDelivered = Boolean(user.retention?.[`${kind}NotificationDeliveredAt`]);
    const [emailResult, notificationResult] = await Promise.allSettled([
      emailDelivered ? Promise.resolve(true) : sendEmailMilestone(user, kind, now),
      notificationDelivered ? Promise.resolve(true) : sendNotificationMilestone(user, kind, now)
    ]);
    return emailResult.status === "fulfilled" && emailResult.value === true &&
      notificationResult.status === "fulfilled" && notificationResult.value === true;
  }

  async function processAccount(user, now) {
    if (!user.createdAt || user.role !== "user" || user.status !== "active" || user.retention?.deletedAt) return "skipped";
    if (user.retention?.eligible === false) return "cancelled";
    const age = now.getTime() - new Date(user.createdAt).getTime();
    if (age < 0) return "skipped";
    if (!user.retention?.scheduledDeletionAt) {
      await models.User.updateOne({ _id: user._id, "retention.scheduledDeletionAt": null }, { $set: { "retention.scheduledDeletionAt": new Date(user.createdAt.getTime() + 45 * DAY_MS) } });
      user.retention = { ...(user.retention || {}), scheduledDeletionAt: new Date(user.createdAt.getTime() + 45 * DAY_MS) };
    }
    let warningReady = Boolean(user.retention?.warningDeliveredAt && user.retention?.warningNotificationDeliveredAt);
    if (age >= 20 * DAY_MS && !warningReady) {
      if (await hasActiveMembership(user._id, now)) {
        await cancelForMembership(user, now);
        return "cancelled";
      }
      warningReady = await sendMilestone(user, "warning", now);
    }
    if (age < 45 * DAY_MS) return "available";
    if (!warningReady) return "email_pending";
    if (user.retention?.eligible === false) return "cancelled";
    if (await hasActiveMembership(user._id, now)) {
      await cancelForMembership(user, now);
      return "cancelled";
    }
    if (await hasUnresolvedObligations(user._id)) {
      await models.User.updateOne({ _id: user._id }, { $set: { "retention.protectedAt": now, "retention.protectionReason": "unresolved_financial_obligation" } });
      return "protected";
    }
    if (!user.retention?.finalDeliveredAt || !user.retention?.finalNotificationDeliveredAt) {
      if (!await sendMilestone(user, "final", now)) return "email_pending";
    }
    // Recheck membership/financial eligibility after email delivery, before deactivation.
    if (await hasActiveMembership(user._id, now)) {
      await cancelForMembership(user, now);
      return "cancelled";
    }
    if (await hasUnresolvedObligations(user._id)) return "protected";
    const anonymizedEmail = `deleted-${user._id}@account.invalid`;
    const changed = await models.User.updateOne(
      { _id: user._id, status: "active", "retention.eligible": { $ne: false }, "retention.warningDeliveredAt": { $ne: null }, "retention.warningNotificationDeliveredAt": { $ne: null }, "retention.finalDeliveredAt": { $ne: null }, "retention.finalNotificationDeliveredAt": { $ne: null }, createdAt: { $lte: new Date(now.getTime() - 45 * DAY_MS) } },
      { $set: {
      status: "inactive", email: anonymizedEmail, username: `deleted_${String(user._id).slice(-20)}`,
        firstName: "Deleted", lastName: "Account", phone: "",
        profilePictureUrl: null, passwordResetTokenHash: null, passwordResetExpiresAt: null,
        "retention.eligible": false, "retention.deletedAt": now,
        "retention.deletionOutcome": "deactivated_and_anonymized_no_membership"
      }, $inc: { sessionVersion: 1 } }
    );
    return changed.modifiedCount === 1 ? "deleted" : "skipped";
  }

  async function processRetention(now = new Date()) {
    const summary = { examined: 0, warned: 0, deleted: 0, cancelled: 0, protected: 0, emailPending: 0, errors: 0 };
    const eligible = await models.User.find({ role: "user", status: "active", createdAt: { $lte: now }, "retention.deletedAt": null }).sort({ createdAt: 1 }).limit(BATCH_SIZE).lean();
    for (const user of eligible) {
      summary.examined++;
      try {
        const result = await processAccount(user, now);
        if (result === "deleted") summary.deleted++;
        if (result === "cancelled") summary.cancelled++;
        if (result === "protected") summary.protected++;
        if (result === "email_pending") summary.emailPending++;
        if (result === "available" && new Date(user.createdAt).getTime() <= now.getTime() - 20 * DAY_MS && !user.retention?.warningDeliveredAt) summary.warned++;
      } catch (error) {
        summary.errors++;
        logger.error("Account retention processing failed:", String(user._id), error.message);
      }
    }
    return summary;
  }

  return { processRetention, processAccount, hasActiveMembership, hasUnresolvedObligations };
}

module.exports = {
  createAccountRetentionService,
  DAY_MS,
  RETENTION_EMAIL_RETRY_DELAYS_MS,
  retentionEmailRetryDelay
};