"use strict";

const { randomUUID } = require("node:crypto");
const POINTS_PER_USD = 16;
const WALLET_CATEGORIES = Object.freeze(["main", "transcription", "noteTaking"]);

function parseUsdCents(value) {
  const text = typeof value === "number" ? String(value) : String(value ?? "").trim();
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

function centsToUsd(cents) {
  if (!Number.isSafeInteger(cents)) return 0;
  return Number((cents / 100).toFixed(2));
}

function centsToPoints(cents) {
  if (!Number.isSafeInteger(cents) || cents <= 0) return 0;
  return Number((cents * POINTS_PER_USD / 100).toFixed(2));
}

function completedWithdrawalCents(records) {
  return (records || []).reduce((sum, record) => {
    if (record?.status !== "paid") return sum;
    const amount = Number(record.amountCents);
    return Number.isSafeInteger(amount) && amount > 0 && Number.isSafeInteger(sum + amount)
      ? sum + amount : sum;
  }, 0);
}

function buildLeaderboardEntry({ user, mainCents, transcriptionCents, noteTakingCents, withdrawalCents, settings = {} }) {
  const walletCents = {
    main: Number.isSafeInteger(mainCents) && mainCents > 0 ? mainCents : 0,
    transcription: Number.isSafeInteger(transcriptionCents) && transcriptionCents > 0 ? transcriptionCents : 0,
    noteTaking: Number.isSafeInteger(noteTakingCents) && noteTakingCents > 0 ? noteTakingCents : 0
  };
  const walletPoints = Object.fromEntries(WALLET_CATEGORIES.map(category => [category, centsToPoints(walletCents[category])]));
  const totalCents = WALLET_CATEGORIES.reduce((sum, category) => sum + walletCents[category], 0);
  const totalWithdrawalsCents = Number.isSafeInteger(withdrawalCents) && withdrawalCents > 0 ? withdrawalCents : 0;
  return {
    memberId: String(user?._id ?? user?.id ?? ""),
    fullName: [settings.displayFirstName ?? user?.firstName, settings.displayLastName ?? user?.lastName].filter(Boolean).join(" ").trim() || "Member",
    profilePictureUrl: user?.profilePictureUrl || null,
    wallets: Object.fromEntries(WALLET_CATEGORIES
      .filter(category => walletCents[category] > 0)
      .map(category => [category, { usd: centsToUsd(walletCents[category]), points: walletPoints[category] }])),
    totalPoints: centsToPoints(totalCents),
    totalWithdrawals: settings.showWithdrawals === true && totalWithdrawalsCents > 0
      ? { usd: centsToUsd(totalWithdrawalsCents), points: centsToPoints(totalWithdrawalsCents) }
      : null,
    featured: settings.featured === true,
    visible: settings.visible !== false,
    manualRank: Number.isSafeInteger(settings.manualRank) && settings.manualRank > 0 ? settings.manualRank : null
  };
}

function toPublicEntry(entry, position) {
  return {
    position,
    fullName: entry.fullName,
    profilePictureUrl: entry.profilePictureUrl,
    wallets: entry.wallets,
    totalWithdrawals: entry.totalWithdrawals,
    totalPoints: entry.totalPoints,
    featured: entry.featured
  };
}

function compareEntries(a, b) {
  if (a.manualRank !== null || b.manualRank !== null) {
    if (a.manualRank === null) return 1;
    if (b.manualRank === null) return -1;
    if (a.manualRank !== b.manualRank) return a.manualRank - b.manualRank;
  }
  if (a.featured !== b.featured) return a.featured ? -1 : 1;
  if (a.totalPoints !== b.totalPoints) return b.totalPoints - a.totalPoints;
  return a.fullName.localeCompare(b.fullName);
}

function orderEntries(entries) {
  const manual = entries.filter(entry => entry.manualRank !== null)
    .sort((a, b) => a.manualRank - b.manualRank || a.fullName.localeCompare(b.fullName));
  const automatic = entries.filter(entry => entry.manualRank === null)
    .sort((a, b) => (a.featured === b.featured ? 0 : a.featured ? -1 : 1) || b.totalPoints - a.totalPoints || a.fullName.localeCompare(b.fullName));
  const ordered = [];
  while (ordered.length < entries.length) {
    const nextManual = manual[0];
    const position = ordered.length + 1;
    if (nextManual && Math.min(nextManual.manualRank, entries.length) <= position) {
      ordered.push(manual.shift());
    } else if (automatic.length) {
      ordered.push(automatic.shift());
    } else {
      ordered.push(manual.shift());
    }
  }
  return ordered;
}

function topEntriesByPoints(entries, limit = 3) {
  const safeLimit = Number.isSafeInteger(limit) && limit > 0 ? limit : 3;
  return [...entries]
    .sort((a, b) => b.totalPoints - a.totalPoints || a.fullName.localeCompare(b.fullName))
    .slice(0, safeLimit)
    .map((entry, index) => ({ ...entry, position: index + 1 }));
}

function errorWithCode(code, message, statusCode) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

async function applyWalletAdjustment({
  userId, founderId, category, direction, amountCents, reason, idempotencyKey,
  walletDefinitions, mongooseInstance, auditContext = {}
}) {
  if (!WALLET_CATEGORIES.includes(category)) throw errorWithCode("INVALID_WALLET", "Choose a supported wallet.", 400);
  if (!["credit", "debit"].includes(direction)) throw errorWithCode("INVALID_DIRECTION", "Choose credit or debit.", 400);
  if (!Number.isSafeInteger(amountCents) || amountCents < 1) throw errorWithCode("INVALID_AMOUNT", "Enter a valid USD amount.", 400);
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 500) {
    throw errorWithCode("ADJUSTMENT_REASON_REQUIRED", "A reason of 1–500 characters is required.", 400);
  }
  if (typeof idempotencyKey !== "string" || idempotencyKey.trim().length < 8 || idempotencyKey.trim().length > 100) {
    throw errorWithCode("IDEMPOTENCY_KEY_REQUIRED", "A valid adjustment request key is required.", 400);
  }
  const normalizedIdempotencyKey = idempotencyKey.trim();
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(normalizedIdempotencyKey)) {
    throw errorWithCode("IDEMPOTENCY_KEY_REQUIRED", "The adjustment request key contains unsupported characters.", 400);
  }

  const definition = walletDefinitions[category];
  if (!definition) throw errorWithCode("INVALID_WALLET", "Choose a supported wallet.", 400);
  const requestModel = definition.requestModel;
  const existing = requestModel
    ? await requestModel.exists({ founderId, idempotencyKey: normalizedIdempotencyKey })
    : await definition.transactionModel.exists({ createdByFounderId: founderId, idempotencyKey: normalizedIdempotencyKey });
  if (existing) {
    throw errorWithCode("DUPLICATE_ADJUSTMENT", "This adjustment request was already processed.", 409);
  }
  let session;
  let result;
  try {
    session = await mongooseInstance.startSession();
    await session.withTransaction(async () => {
      let walletReference = `FOUNDER-${category}-${randomUUID()}`;
      if (requestModel) {
        await requestModel.create([{
          founderId,
          idempotencyKey: normalizedIdempotencyKey,
          userId,
          walletReference,
          category,
          direction,
          amountCents,
          reason: reason.trim(),
          previousBalanceCents: 1,
          newBalanceCents: 1
        }], { session });
        result = { walletReference };
      }
      let wallet = await definition.walletModel.findOne({ userId }).session(session);
      if (!wallet) {
        const [created] = await definition.walletModel.create([{
          userId,
          ...(category === "main" ? { currency: "USD", pendingEarningsCents: 0, totalEarningsCents: 0, totalWithdrawalsCents: 0 } : {}),
          ...(category === "transcription" ? { currency: "USD", pendingEarningsCents: 0, totalEarningsCents: 0, totalWithdrawalsCents: 0 } : {}),
          ...(category === "noteTaking" ? { reservedBalanceCents: 0, totalPurchasedCents: 0, totalSpentCents: 0, totalEarningsCents: 0, totalWithdrawalsCents: 0 } : {}),
          availableBalanceCents: 0
        }], { session });
        wallet = created;
      }

      const beforeCents = wallet.availableBalanceCents;
      if (!Number.isSafeInteger(beforeCents) || beforeCents < 0) {
        throw errorWithCode("WALLET_INTEGRITY", "The wallet balance is invalid; no adjustment was made.", 409);
      }
      const delta = direction === "credit" ? amountCents : -amountCents;
      const afterCents = beforeCents + delta;
      if (!Number.isSafeInteger(afterCents)) throw errorWithCode("WALLET_INTEGRITY", "Wallet balance exceeds safe limits.", 409);
      if (afterCents < 0) throw errorWithCode("INSUFFICIENT_BALANCE", "This debit would create a negative balance.", 400);
      result = { walletReference };
      if (requestModel) {
        await requestModel.updateOne(
          { founderId, idempotencyKey: normalizedIdempotencyKey },
          { $set: { previousBalanceCents: beforeCents, newBalanceCents: afterCents } },
          { session, runValidators: true }
        );
      }

      const balanceUpdate = direction === "credit"
        ? { availableBalanceCents: beforeCents }
        : { availableBalanceCents: beforeCents };
      const updated = await definition.walletModel.findOneAndUpdate(
        { _id: wallet._id, userId, ...balanceUpdate },
        { $inc: { availableBalanceCents: delta } },
        { returnDocument: "after", runValidators: true, session }
      );
      if (!updated) throw errorWithCode("WALLET_CONFLICT", "Wallet changed concurrently; retry the adjustment.", 409);

      const reference = walletReference;
      const ledgerRecord = {
        userId,
        type: category === "noteTaking" ? "admin_adjustment" : "adjustment",
        amountCents,
        currency: "USD",
        status: "completed",
        reference,
        description: `Founder ${direction}: ${reason.trim()}`.slice(0, 240),
        createdByFounderId: founderId,
        idempotencyKey: normalizedIdempotencyKey,
        walletCategory: category,
        adjustmentDirection: direction,
        adjustmentBeforeCents: beforeCents,
        adjustmentAfterCents: afterCents,
        adjustmentReason: reason.trim(),
        completedAt: new Date(),
        ...(category === "main" ? {
          adjustmentField: "availableBalance",
          createdByAdminId: undefined
        } : {}),
        ...(category === "noteTaking" ? { walletId: wallet._id } : {})
      };
      if (category === "noteTaking" && direction === "debit") ledgerRecord.amountCents = -amountCents;
      await definition.transactionModel.create([ledgerRecord], { session });
      if (definition.auditModel) {
        await definition.auditModel.create([{
          actorUserId: founderId,
          targetUserId: userId,
          action: `leaderboard.wallet.${direction}`,
          reason: reason.trim(),
          before: { walletCategory: category, availableBalance: centsToUsd(beforeCents), currency: "USD" },
          after: { walletCategory: category, availableBalance: centsToUsd(afterCents), amount: centsToUsd(amountCents), direction, currency: "USD" },
          ipAddress: auditContext.ipAddress || null,
          userAgent: auditContext.userAgent || null
        }], { session });
      }
      result = { ...result, category, direction, amountCents, previousBalanceCents: beforeCents, newBalanceCents: afterCents, reason: reason.trim() };
    });
    return result;
  } catch (error) {
    if (error.code === 11000) throw errorWithCode("DUPLICATE_ADJUSTMENT", "This adjustment request was already processed.", 409);
    if (/transaction numbers are only allowed|replica set|mongos|does not support transactions/i.test(error.message || "")) {
      throw errorWithCode("TRANSACTIONS_REQUIRED", "MongoDB transaction support is required. No wallet adjustment was processed.", 503);
    }
    throw error;
  } finally {
    if (session) await session.endSession();
  }
}

module.exports = {
  POINTS_PER_USD,
  WALLET_CATEGORIES,
  applyWalletAdjustment,
  buildLeaderboardEntry,
  centsToPoints,
  centsToUsd,
  compareEntries,
  completedWithdrawalCents,
  orderEntries,
  parseUsdCents,
  topEntriesByPoints,
  toPublicEntry
};