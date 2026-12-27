"use strict";

const mongoose = require("mongoose");
const User = require("../models/User");
const Membership = require("../models/Membership");
const MembershipPurchase = require("../models/MembershipPurchase");
const Commission = require("../models/Commission");
const Wallet = require("../models/Wallet");
const WalletTransaction = require("../models/WalletTransaction");
const { sendCommissionEmail } = require("./achievementNotificationEmailService");
const { createAccountNotification } = require("./accountNotificationService");

function codedError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

async function fulfilMembershipPurchase(purchaseId, options = {}) {
  const paymentMethod = options.paymentMethod || "daraja";
  if (!["daraja", "wallet"].includes(paymentMethod)) {
    throw codedError("INVALID_PAYMENT_METHOD");
  }
  if (!mongoose.isValidObjectId(purchaseId)) {
    throw codedError("PURCHASE_NOT_FOUND");
  }

  const session = await mongoose.startSession();
  let result;
  let commissionNotifications = [];

  try {
    await session.withTransaction(async () => {
      commissionNotifications = [];
      const purchase = await MembershipPurchase.findById(purchaseId)
        .session(session);

      if (!purchase) throw codedError("PURCHASE_NOT_FOUND");
      if (paymentMethod === "wallet") {
        if (purchase.paymentMethod !== "wallet" || purchase.paymentStatus !== "pending") {
          throw codedError("PAYMENT_NOT_VERIFIED");
        }
      } else if (purchase.paymentStatus !== "verified") {
        throw codedError("PAYMENT_NOT_VERIFIED");
      }
      if (purchase.membershipId || purchase.activatedAt) {
        throw codedError("ALREADY_FULFILLED");
      }

      const paymentAmountCents = Number.isSafeInteger(purchase.paymentAmountCents)
        ? purchase.paymentAmountCents
        : purchase.purchaseType === "upgrade"
          ? null
          : purchase.priceCents;

      if (!Number.isSafeInteger(paymentAmountCents) || paymentAmountCents < 1) {
        throw codedError("INVALID_PURCHASE_SNAPSHOT");
      }

      const amounts = purchase.commissionAmountsCentsSnapshot;
      const commissionsEnabled = purchase.commissionEnabledSnapshot;

      const totalSnapshotCommissionCents = Array.isArray(amounts)
        ? amounts.reduce(
            (sum, amount) => sum + (
              Number.isSafeInteger(amount) && amount >= 0 ? amount : 0
            ),
            0
          )
        : NaN;

      if (
        !Number.isSafeInteger(purchase.priceCents) ||
        purchase.priceCents < 1 ||
        purchase.currency !== "USD" ||
        typeof commissionsEnabled !== "boolean" ||
        !Array.isArray(amounts) ||
        amounts.length !== 4 ||
        !amounts.every(
          amount => Number.isSafeInteger(amount) && amount >= 0
        ) ||
        !Number.isSafeInteger(totalSnapshotCommissionCents) ||
        (
          commissionsEnabled &&
          totalSnapshotCommissionCents > purchase.priceCents
        ) ||
        !Number.isSafeInteger(purchase.durationDays) ||
        purchase.durationDays < 1
      ) {
        throw codedError("INVALID_PURCHASE_SNAPSHOT");
      }

      const purchaser = await User.findById(purchase.purchaserUserId)
        .select("_id referredBy firstName lastName")
        .session(session);

      if (!purchaser) throw codedError("PURCHASER_NOT_FOUND");


      const now = new Date();

      if (paymentMethod === "wallet") {
        const debit = await Wallet.findOneAndUpdate(
          {
            userId: purchaser._id,
            currency: "USD",
            availableBalanceCents: { $gte: paymentAmountCents }
          },
          { $inc: { availableBalanceCents: -paymentAmountCents } },
          { returnDocument: "after", session }
        );

        if (!debit) throw codedError("INSUFFICIENT_WALLET_BALANCE");

        await WalletTransaction.create(
          [{
            membershipPurchaseId: purchase._id,
            userId: purchaser._id,
            type: "membership_purchase",
            amountCents: paymentAmountCents,
            currency: "USD",
            status: "completed",
            reference: purchase.purchaseReference,
              description: purchase.purchaseType === "upgrade"
                ? `Membership upgrade: ${purchase.sourcePlanKey || "current"} to ${purchase.planKey}`
                : `Membership purchase: ${purchase.planKey}`,
            completedAt: now
          }],
          { session }
        );
      }

      const sourceMembership = purchase.purchaseType === "upgrade"
        ? await Membership.findOne({
            _id: purchase.sourceMembershipId,
            userId: purchaser._id,
            status: "active",
            startsAt: { $lte: now },
            expiresAt: { $gt: now }
          }).session(session)
        : null;

      if (purchase.purchaseType === "upgrade" && !sourceMembership) {
        throw codedError("UPGRADE_SOURCE_CHANGED");
      }

      // A new purchase preserves existing paid time by starting after the
      // latest active membership. An upgrade swaps the active tier now and
      // preserves the source membership's expiry date.
      const latestMembership = purchase.purchaseType === "upgrade"
        ? null
        : await Membership.findOne({
            userId: purchaser._id,
            status: "active",
            expiresAt: { $gt: now }
          })
            .sort({ expiresAt: -1, _id: -1 })
            .select("expiresAt")
            .session(session);

      const startsAt = purchase.purchaseType === "upgrade"
        ? now
        : latestMembership && latestMembership.expiresAt > now
          ? new Date(latestMembership.expiresAt)
          : now;

      const expiresAt = new Date(
        purchase.purchaseType === "upgrade"
          ? sourceMembership.expiresAt.getTime()
          : startsAt.getTime() + purchase.durationDays * 86400000
      );

      if (!Number.isFinite(expiresAt.getTime())) {
        throw codedError("INVALID_PURCHASE_SNAPSHOT");
      }

      const membership = new Membership({
        userId: purchaser._id,
        planId: purchase.planId,
        planKey: purchase.planKey,
        priceCents: purchase.priceCents,
        currency: "USD",
        services: purchase.services,
        status: "active",
        purchaseId: purchase._id,
        startsAt,
        expiresAt,
        activatedAt: now
      });

      await membership.save({ session });

      if (sourceMembership) {
        const cancelled = await Membership.updateOne(
          {
            _id: sourceMembership._id,
            userId: purchaser._id,
            status: "active"
          },
          {
            $set: {
              status: "cancelled",
              cancelledAt: now
            }
          },
          { session }
        );

        if (cancelled.modifiedCount !== 1) {
          throw codedError("UPGRADE_SOURCE_CHANGED");
        }
      }

      await createAccountNotification({
        recipientId: purchaser._id,
        type: "membership_activated",
        title: "Membership activated",
        body: "Your PrimeTask membership is now active. Sign in to access your membership services.",
        category: "membership",
        url: "/dashboard/",
        dedupeKey: `membership:${purchase._id}:activated`,
        session
      });

      let commissionsCreated = 0;
      let totalCommissionCents = 0;

      const visited = new Set([String(purchaser._id)]);
      let sponsorId = purchaser.referredBy;

      for (let level = 1; level <= 4 && sponsorId; level += 1) {
        const sponsorIdString = String(sponsorId);

        // Stop malformed referral cycles instead of paying the same person twice.
        if (visited.has(sponsorIdString)) break;
        visited.add(sponsorIdString);

        const sponsor = await User.findById(sponsorId)
          .select("_id referredBy firstName email")
          .session(session);

        if (!sponsor) break;

        const amountCents = amounts[level - 1];

        if (
          commissionsEnabled &&
          Number.isSafeInteger(amountCents) &&
          amountCents > 0
        ) {
          const [commission] = await Commission.create(
            [{
              membershipId: membership._id,
              beneficiaryUserId: sponsor._id,
              purchaserUserId: purchaser._id,
              level,
              amountCents,
              currency: "USD",
              status: "paid",
              paidAt: now
            }],
            { session }
          );

          await Wallet.findOneAndUpdate(
            { userId: sponsor._id },
            {
              $setOnInsert: {
                userId: sponsor._id,
                currency: "USD"
              },
              $inc: {
                availableBalanceCents: amountCents,
                totalEarningsCents: amountCents
              }
            },
            {
              upsert: true,
              returnDocument: "after",
              session,
              setDefaultsOnInsert: true
            }
          );

          const [walletTransaction] = await WalletTransaction.create(
            [{
              commissionId: commission._id,
              userId: sponsor._id,
              type: "commission",
              amountCents,
              currency: "USD",
              status: "completed",
              reference: purchase.purchaseReference,
              description:
                `Level ${level} referral commission for membership purchase ${purchase.purchaseReference}`,
              relatedUserId: purchaser._id,
              completedAt: now
            }],
            { session }
          );

          await Commission.updateOne(
            { _id: commission._id },
            { $set: { walletTransactionId: walletTransaction._id } },
            { session }
          );

          await createAccountNotification({
            recipientId: sponsor._id,
            type: "commission_received",
            title: "Referral commission received",
            body: "A referral commission has been credited to your PrimeTask wallet.",
            category: "earnings",
            url: "/dashboard/wallet.html",
            dedupeKey: `commission:${membership._id}:${sponsor._id}:${level}`,
            session
          });

          commissionsCreated += 1;
          totalCommissionCents += amountCents;
          if (sponsor.email) {
            commissionNotifications.push({
              email: sponsor.email,
              firstName: sponsor.firstName,
              amountCents,
              downlineName: `${purchaser.firstName} ${purchaser.lastName}`.trim(),
              level
            });
          }
        }

        sponsorId = sponsor.referredBy;
      }

      const purchaseGuard = {
        _id: purchase._id,
        paymentStatus: paymentMethod === "wallet" ? "pending" : "verified",
        membershipId: null,
        activatedAt: null
      };

      if (paymentMethod === "wallet") {
        purchaseGuard.paymentMethod = "wallet";
      }

      const purchaseSet = {
        membershipId: membership._id,
        activatedAt: now
      };

      if (paymentMethod === "wallet") {
        purchaseSet.paymentStatus = "verified";
      }

      const updatedPurchase = await MembershipPurchase.updateOne(
        purchaseGuard,
        { $set: purchaseSet },
        { session }
      );

      if (updatedPurchase.modifiedCount !== 1) {
        throw codedError("PURCHASE_CHANGED");
      }

      // Membership activation overrides a pending retention decision in the
      // same transaction that grants the qualifying membership.
      await User.updateOne(
        { _id: purchaser._id, "retention.eligible": { $ne: false } },
        { $set: {
          "retention.eligible": false,
          "retention.finalStatus": "cancelled",
          "retention.cancelledAt": now,
          "retention.cancellationReason": "active_membership"
        } },
        { session }
      );

      result = {
        purchaseId: String(purchase._id),
        membershipId: String(membership._id),
        startsAt,
        expiresAt,
        commissionsCreated,
        totalCommissionCents
      };
    });

    for (const notification of commissionNotifications) {
      try {
        await sendCommissionEmail(notification);
      } catch (emailError) {
        console.error(
          "Commission notification email failed:",
          emailError.message
        );
      }
    }

    return result;
  } finally {
    await session.endSession();
  }
}

module.exports = { fulfilMembershipPurchase };
