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

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH_SIZE = 100;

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

  async function sendMilestone(user, kind, now) {
    const path = kind === "warning" ? "warning" : "final";
    const sentPath = `retention.${path}DeliveredAt`;
    const attemptsPath = `retention.${path}Attempts`;
    const statusPath = `retention.${path}Status`;
    const claimedPath = `retention.${path}ClaimedAt`;
    const lock = await models.User.updateOne(
      { _id: user._id, "retention.eligible": { $ne: false }, [sentPath]: null, $or: [{ [claimedPath]: null }, { [claimedPath]: { $lt: new Date(now.getTime() - 15 * 60 * 1000) } }] },
      { $set: { [statusPath]: "sending", [claimedPath]: now }, $inc: { [attemptsPath]: 1 } }
    );
    if (lock.modifiedCount !== 1) return false;
    try {
      await deliver({ kind, user, deletionDate: user.retention?.scheduledDeletionAt || new Date(user.createdAt.getTime() + 45 * DAY_MS) });
      await models.User.updateOne(
        { _id: user._id, [sentPath]: null, [claimedPath]: now },
        { $set: { [sentPath]: now, [statusPath]: "sent", [`retention.${path}LastError`]: "" } }
      );
      return true;
    } catch (error) {
      await models.User.updateOne(
        { _id: user._id, [sentPath]: null, [claimedPath]: now },
        { $set: { [statusPath]: "failed", [`retention.${path}LastError`]: String(error.message || error).slice(0, 500) } }
      );
      logger.error("Account retention email delivery failed:", String(user._id), kind, error.message);
      return false;
    }
  }

  async function processAccount(user, now) {
    if (!user.createdAt || user.role !== "user" || user.status !== "active" || user.retention?.deletedAt) return "skipped";
    const age = now.getTime() - new Date(user.createdAt).getTime();
    if (age < 0) return "skipped";
    if (!user.retention?.scheduledDeletionAt) {
      await models.User.updateOne({ _id: user._id, "retention.scheduledDeletionAt": null }, { $set: { "retention.scheduledDeletionAt": new Date(user.createdAt.getTime() + 45 * DAY_MS) } });
      user.retention = { ...(user.retention || {}), scheduledDeletionAt: new Date(user.createdAt.getTime() + 45 * DAY_MS) };
    }
    if (age >= 20 * DAY_MS && !user.retention?.warningDeliveredAt) {
      if (await hasActiveMembership(user._id, now)) {
        await cancelForMembership(user, now);
        return "cancelled";
      }
      await sendMilestone(user, "warning", now);
    }
    if (age < 45 * DAY_MS) return "available";
    if (user.retention?.eligible === false) return "cancelled";
    if (await hasActiveMembership(user._id, now)) {
      await cancelForMembership(user, now);
      return "cancelled";
    }
    if (await hasUnresolvedObligations(user._id)) {
      await models.User.updateOne({ _id: user._id }, { $set: { "retention.protectedAt": now, "retention.protectionReason": "unresolved_financial_obligation" } });
      return "protected";
    }
    if (!user.retention?.finalDeliveredAt) {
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
      { _id: user._id, status: "active", "retention.eligible": { $ne: false }, "retention.finalDeliveredAt": { $ne: null }, createdAt: { $lte: new Date(now.getTime() - 45 * DAY_MS) } },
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

module.exports = { createAccountRetentionService, DAY_MS };