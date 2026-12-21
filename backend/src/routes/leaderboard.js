"use strict";

const express = require("express");
const mongoose = require("mongoose");
const crypto = require("node:crypto");
const cloudinary = require("cloudinary").v2;
const User = require("../models/User");
const Wallet = require("../models/Wallet");
const TranscriptionWallet = require("../models/TranscriptionWallet");
const NotesWallet = require("../models/NotesWallet");
const Withdrawal = require("../models/Withdrawal");
const TranscriptionWithdrawal = require("../models/TranscriptionWithdrawal");
const NotesWithdrawal = require("../models/NotesWithdrawal");
const LeaderboardConfig = require("../models/LeaderboardConfig");
const LeaderboardMemberSetting = require("../models/LeaderboardMemberSetting");
const LeaderboardSnapshot = require("../models/LeaderboardSnapshot");
const FounderAuditLog = require("../models/FounderAuditLog");
const FounderWalletAdjustment = require("../models/FounderWalletAdjustment");
const WalletTransaction = require("../models/WalletTransaction");
const TranscriptionWalletTransaction = require("../models/TranscriptionWalletTransaction");
const NotesTransaction = require("../models/NotesTransaction");
const { createRequireFounderAuth, csrfProtection } = require("../middleware/requireFounderAuth");
const {
  applyWalletAdjustment,
  buildLeaderboardEntry,
  centsToUsd,
  orderEntries,
  completedWithdrawalCents,
  parseUsdCents,
  toPublicEntry
} = require("../services/leaderboardService");

const router = express.Router();
router.use(createRequireFounderAuth());
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

const walletDefinitions = {
  main: { walletModel: Wallet, transactionModel: WalletTransaction, withdrawalModel: Withdrawal, auditModel: FounderAuditLog, requestModel: FounderWalletAdjustment },
  transcription: { walletModel: TranscriptionWallet, transactionModel: TranscriptionWalletTransaction, withdrawalModel: TranscriptionWithdrawal, auditModel: FounderAuditLog, requestModel: FounderWalletAdjustment },
  noteTaking: { walletModel: NotesWallet, transactionModel: NotesTransaction, withdrawalModel: NotesWithdrawal, auditModel: FounderAuditLog, requestModel: FounderWalletAdjustment }
};

function validId(value) { return mongoose.isValidObjectId(value); }
function clean(value, max = 500) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }
function pageParams(query) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 25));
  return { page, limit, skip: (page - 1) * limit };
}

async function getConfig(session) {
  const query = LeaderboardConfig.findOne({ key: "leaderboard" });
  if (session) query.session(session);
  return (await query.lean()) || { enabled: false, published: false };
}

async function buildEntries({ query = "", includeHidden = false, session } = {}) {
  const userFilter = { role: "user", status: "active" };
  const search = clean(query, 120);
  const usersQuery = User.find(userFilter).select("firstName lastName profilePictureUrl").lean();
  if (session) usersQuery.session(session);
  const users = await usersQuery;
  if (!users.length) return [];
  const ids = users.map(user => user._id);
  const opts = session ? { session } : {};
  const [main, transcription, noteTaking, mainWithdrawals, transcriptionWithdrawals, notesWithdrawals, settings] = await Promise.all([
    Wallet.find({ userId: { $in: ids } }).select("userId availableBalanceCents").lean().setOptions(opts),
    TranscriptionWallet.find({ userId: { $in: ids } }).select("userId availableBalanceCents").lean().setOptions(opts),
    NotesWallet.find({ userId: { $in: ids } }).select("userId availableBalanceCents").lean().setOptions(opts),
    Withdrawal.find({ userId: { $in: ids }, status: "paid" }).select("userId amountCents status").lean().setOptions(opts),
    TranscriptionWithdrawal.find({ userId: { $in: ids }, status: "paid" }).select("userId amountCents status").lean().setOptions(opts),
    NotesWithdrawal.find({ userId: { $in: ids }, status: "paid" }).select("userId amountCents status").lean().setOptions(opts),
    LeaderboardMemberSetting.find({ userId: { $in: ids } }).lean().setOptions(opts)
  ]);
  const byUser = rows => new Map(rows.map(row => [String(row.userId), row]));
  const mainMap = byUser(main), transcriptionMap = byUser(transcription), notesMap = byUser(noteTaking);
  const settingsMap = byUser(settings);
  const withdrawalRows = new Map();
  for (const row of [...mainWithdrawals, ...transcriptionWithdrawals, ...notesWithdrawals]) {
    const key = String(row.userId);
    if (!withdrawalRows.has(key)) withdrawalRows.set(key, []);
    withdrawalRows.get(key).push(row);
  }
  const ranked = orderEntries(users.map(user => {
    const key = String(user._id);
    const preference = settingsMap.get(key) || {};
    return buildLeaderboardEntry({
      user,
      mainCents: mainMap.get(key)?.availableBalanceCents,
      transcriptionCents: transcriptionMap.get(key)?.availableBalanceCents,
      noteTakingCents: notesMap.get(key)?.availableBalanceCents,
      withdrawalCents: completedWithdrawalCents(withdrawalRows.get(key)),
      settings: {
        ...preference,
        displayFirstName: preference.displayFirstName ?? user.firstName,
        displayLastName: preference.displayLastName ?? user.lastName,
        showWithdrawals: preference.showWithdrawals === true
      }
    });
  }).filter(entry => includeHidden || entry.visible)).map((entry, index) => ({ ...entry, position: index + 1 }));
  if (!search) return ranked;
  const normalized = search.toLocaleLowerCase();
  return ranked.filter(entry => entry.fullName.toLocaleLowerCase().includes(normalized));
}

router.get("/config", async (_req, res) => {
  try {
    const config = await getConfig();
    return res.json({ success: true, config: { enabled: Boolean(config.enabled), published: Boolean(config.published) } });
  } catch (error) {
    console.error("Founder leaderboard configuration read failed:", error.message);
    return res.status(503).json({ success: false, message: "Leaderboard settings are temporarily unavailable." });
  }
});

router.get("/summary", async (_req, res) => {
  try {
    const [main, transcription, noteTaking, withdrawals] = await Promise.all([
      Wallet.aggregate([{ $group: { _id: null, availableCents: { $sum: "$availableBalanceCents" } } }]),
      TranscriptionWallet.aggregate([{ $group: { _id: null, availableCents: { $sum: "$availableBalanceCents" } } }]),
      NotesWallet.aggregate([{ $group: { _id: null, availableCents: { $sum: "$availableBalanceCents" } } }]),
      Promise.all([
        Withdrawal.aggregate([{ $match: { status: "paid" } }, { $group: { _id: null, paidCents: { $sum: "$amountCents" } } }]),
        TranscriptionWithdrawal.aggregate([{ $match: { status: "paid" } }, { $group: { _id: null, paidCents: { $sum: "$amountCents" } } }]),
        NotesWithdrawal.aggregate([{ $match: { status: "paid" } }, { $group: { _id: null, paidCents: { $sum: "$amountCents" } } }])
      ])
    ]);
    const sum = rows => Number(rows[0]?.availableCents || 0);
    const paidCents = withdrawals.flat().reduce((total, row) => total + Number(row.paidCents || 0), 0);
    return res.json({ success: true, totals: {
      availableCents: sum(main) + sum(transcription) + sum(noteTaking),
      byWallet: { mainCents: sum(main), transcriptionCents: sum(transcription), noteTakingCents: sum(noteTaking) },
      paidWithdrawalsCents: paidCents
    } });
  } catch (error) {
    console.error("Founder leaderboard financial summary failed:", error.message);
    return res.status(503).json({ success: false, message: "Leaderboard financial totals are temporarily unavailable." });
  }
});

router.patch("/config", csrfProtection, async (req, res) => {
  const keys = Object.keys(req.body || {});
  if (!keys.length || keys.some(key => !["enabled", "published"].includes(key)) || keys.some(key => typeof req.body[key] !== "boolean")) {
    return res.status(400).json({ success: false, message: "Only boolean enabled and published settings are accepted." });
  }
  try {
    const current = await getConfig();
    const next = { enabled: req.body.enabled ?? current.enabled, published: req.body.published ?? current.published };
    if (next.published && !next.enabled) return res.status(400).json({ success: false, message: "Enable the leaderboard before publishing it." });
    const old = { enabled: Boolean(current.enabled), published: Boolean(current.published) };
    const config = await LeaderboardConfig.findOneAndUpdate(
      { key: "leaderboard" },
      { $set: { ...next, updatedByFounderId: req.user._id }, $setOnInsert: { key: "leaderboard" } },
      { upsert: true, returnDocument: "after", runValidators: true }
    );
    await FounderAuditLog.create({ actorUserId: req.user._id, action: "leaderboard.config.update", reason: "Founder changed leaderboard publication settings.", before: old, after: next, ipAddress: req.ip });
    return res.json({ success: true, config: { enabled: config.enabled, published: config.published } });
  } catch (error) {
    console.error("Founder leaderboard configuration update failed:", error.message);
    return res.status(503).json({ success: false, message: "Leaderboard settings could not be updated." });
  }
});

router.get("/members", async (req, res) => {
  try {
    const { page, limit, skip } = pageParams(req.query);
    const entries = await buildEntries({ query: req.query.q, includeHidden: true });
    const ids = entries.slice(skip, skip + limit).map(entry => entry.memberId);
    const settings = await LeaderboardMemberSetting.find({ userId: { $in: ids } }).lean();
    const settingsMap = new Map(settings.map(row => [String(row.userId), row]));
    return res.json({
      success: true,
      data: entries.slice(skip, skip + limit).map(entry => ({
        ...toPublicEntry(entry, entry.position),
        memberId: entry.memberId,
        visible: entry.visible,
        manualRank: entry.manualRank,
        walletBalances: Object.fromEntries(Object.entries(entry.wallets).map(([key, value]) => [key, value.usd])),
        settings: {
          ...(settingsMap.get(entry.memberId) || { visible: true, featured: false, showWithdrawals: false, manualRank: null }),
          displayFirstName: settingsMap.get(entry.memberId)?.displayFirstName ?? entry.fullName.split(" ")[0] ?? "",
          displayLastName: settingsMap.get(entry.memberId)?.displayLastName ?? entry.fullName.split(" ").slice(1).join(" ")
        }
      })),
      pagination: { page, limit, total: entries.length, pages: Math.ceil(entries.length / limit) }
    });
  } catch (error) {
    console.error("Founder leaderboard members failed:", error.message);
    return res.status(503).json({ success: false, message: "Leaderboard member data is temporarily unavailable." });
  }
});

router.get("/members/:memberId/financial-summary", async (req, res) => {
  if (!validId(req.params.memberId)) return res.status(400).json({ success: false, message: "Invalid member reference." });
  const userId = req.params.memberId;
  try {
    const [main, transcription, noteTaking, allWithdrawals, paidWithdrawals] = await Promise.all([
      Wallet.findOne({ userId }).select("availableBalanceCents pendingEarningsCents totalEarningsCents totalWithdrawalsCents").lean(),
      TranscriptionWallet.findOne({ userId }).select("availableBalanceCents pendingEarningsCents totalEarningsCents totalWithdrawalsCents").lean(),
      NotesWallet.findOne({ userId }).select("availableBalanceCents reservedBalanceCents totalEarningsCents totalWithdrawalsCents").lean(),
      Promise.all([
        Withdrawal.find({ userId }).select("amountCents status createdAt updatedAt").lean(),
        TranscriptionWithdrawal.find({ userId }).select("amountCents status createdAt updatedAt").lean(),
        NotesWithdrawal.find({ userId }).select("amountCents status createdAt updatedAt").lean()
      ]),
      Promise.all([
        Withdrawal.find({ userId, status: "paid" }).select("amountCents status createdAt updatedAt").lean(),
        TranscriptionWithdrawal.find({ userId, status: "paid" }).select("amountCents status createdAt updatedAt").lean(),
        NotesWithdrawal.find({ userId, status: "paid" }).select("amountCents status createdAt updatedAt").lean()
      ])
    ]);
    const mapWithdrawals = rows => rows.flatMap((list, index) => list.map(item => ({ category: ["main", "transcription", "noteTaking"][index], amount: centsToUsd(item.amountCents), status: item.status, createdAt: item.createdAt, updatedAt: item.updatedAt })));
    return res.json({ success: true, financial: {
      wallets: {
        main: main || { availableBalanceCents: 0, pendingEarningsCents: 0, totalEarningsCents: 0, totalWithdrawalsCents: 0 },
        transcription: transcription || { availableBalanceCents: 0, pendingEarningsCents: 0, totalEarningsCents: 0, totalWithdrawalsCents: 0 },
        noteTaking: noteTaking || { availableBalanceCents: 0, reservedBalanceCents: 0, totalEarningsCents: 0, totalWithdrawalsCents: 0 }
      },
      withdrawalHistory: mapWithdrawals(allWithdrawals),
      paidWithdrawalHistory: mapWithdrawals(paidWithdrawals)
    } });
  } catch (error) {
    console.error("Founder member financial summary failed:", error.message);
    return res.status(503).json({ success: false, message: "Member financial details are temporarily unavailable." });
  }
});

router.patch("/members/:memberId", csrfProtection, async (req, res) => {
  if (!validId(req.params.memberId)) return res.status(400).json({ success: false, message: "Invalid member reference." });
  const allowed = ["firstName", "lastName", "visible", "featured", "showWithdrawals", "manualRank"];
  const keys = Object.keys(req.body || {});
  if (!keys.length || keys.some(key => !allowed.includes(key))) return res.status(400).json({ success: false, message: "Unsupported member leaderboard update." });
  try {
    const user = await User.findOne({ _id: req.params.memberId, role: "user" });
    if (!user) return res.status(404).json({ success: false, message: "Member not found." });
    const before = { displayFirstName: user.firstName, displayLastName: user.lastName };
    const settingUpdate = {};
    for (const field of ["firstName", "lastName"]) {
      if (!Object.hasOwn(req.body, field)) continue;
      const value = clean(req.body[field], 60);
      if (!value) return res.status(400).json({ success: false, message: `${field} is required.` });
      settingUpdate[field === "firstName" ? "displayFirstName" : "displayLastName"] = value;
    }
    for (const field of ["visible", "featured", "showWithdrawals"]) {
      if (Object.hasOwn(req.body, field)) {
        if (typeof req.body[field] !== "boolean") return res.status(400).json({ success: false, message: `${field} must be true or false.` });
        settingUpdate[field] = req.body[field];
      }
    }
    if (Object.hasOwn(req.body, "manualRank")) {
      const rank = req.body.manualRank;
      if (rank !== null && (!Number.isSafeInteger(rank) || rank < 1 || rank > 1000000)) return res.status(400).json({ success: false, message: "Ranking position must be a positive whole number or null." });
      settingUpdate.manualRank = rank;
    }
    const setting = Object.keys(settingUpdate).length
      ? await LeaderboardMemberSetting.findOneAndUpdate({ userId: user._id }, { $set: settingUpdate, $setOnInsert: { userId: user._id } }, { upsert: true, returnDocument: "after", runValidators: true })
      : await LeaderboardMemberSetting.findOne({ userId: user._id });
    const after = { fullName: [setting?.displayFirstName ?? user.firstName, setting?.displayLastName ?? user.lastName].filter(Boolean).join(" ").trim(), displayFirstName: setting?.displayFirstName ?? user.firstName, displayLastName: setting?.displayLastName ?? user.lastName, visible: setting?.visible ?? true, featured: setting?.featured ?? false, showWithdrawals: setting?.showWithdrawals ?? false, manualRank: setting?.manualRank ?? null };
    await FounderAuditLog.create({ actorUserId: req.user._id, targetUserId: user._id, action: "leaderboard.member.update", reason: "Founder updated leaderboard display or ranking settings.", before, after, ipAddress: req.ip, userAgent: req.get("user-agent") });
    return res.json({ success: true, member: { memberId: String(user._id), ...after }, settings: setting });
  } catch (error) {
    console.error("Founder leaderboard member update failed:", error.message);
    return res.status(503).json({ success: false, message: "Member leaderboard settings could not be updated." });
  }
});

router.post("/members/:memberId/wallet-adjustments", csrfProtection, async (req, res) => {
  if (!validId(req.params.memberId)) return res.status(400).json({ success: false, message: "Invalid member reference." });
  try {
    const member = await User.findOne({ _id: req.params.memberId, role: "user" }).select("_id").lean();
    if (!member) return res.status(404).json({ success: false, message: "Member not found." });
    const amountCents = parseUsdCents(req.body?.amount);
    if (amountCents === null) return res.status(400).json({ success: false, message: "Enter a positive USD amount with up to two decimal places." });
    const adjustment = await applyWalletAdjustment({
      userId: member._id,
      founderId: req.user._id,
      category: req.body?.category,
      direction: req.body?.direction,
      amountCents,
      reason: req.body?.reason,
      idempotencyKey: req.get("idempotency-key") || req.body?.idempotencyKey,
      walletDefinitions,
      mongooseInstance: mongoose,
      auditContext: { ipAddress: req.ip, userAgent: req.get("user-agent") }
    });
    return res.json({ success: true, adjustment: { ...adjustment, previousBalance: centsToUsd(adjustment.previousBalanceCents), newBalance: centsToUsd(adjustment.newBalanceCents), amount: centsToUsd(adjustment.amountCents) } });
  } catch (error) {
    return res.status(error.statusCode || 503).json({ success: false, code: error.code || "LEADERBOARD_ADJUSTMENT_FAILED", message: error.statusCode ? error.message : "Wallet adjustment could not be completed." });
  }
});

router.get("/members/:memberId/withdrawals", async (req, res) => {
  if (!validId(req.params.memberId)) return res.status(400).json({ success: false, message: "Invalid member reference." });
  const { page, limit, skip } = pageParams(req.query);
  try {
    const [main, transcription, noteTaking] = await Promise.all([
      Withdrawal.find({ userId: req.params.memberId, status: "paid" }).select("amountCents status createdAt").lean(),
      TranscriptionWithdrawal.find({ userId: req.params.memberId, status: "paid" }).select("amountCents status createdAt").lean(),
      NotesWithdrawal.find({ userId: req.params.memberId, status: "paid" }).select("amountCents status createdAt").lean()
    ]);
    const items = [
      ...main.map(row => ({ category: "main", amountCents: row.amountCents, completedAt: row.updatedAt || row.createdAt })),
      ...transcription.map(row => ({ category: "transcription", amountCents: row.amountCents, completedAt: row.updatedAt || row.createdAt })),
      ...noteTaking.map(row => ({ category: "noteTaking", amountCents: row.amountCents, completedAt: row.updatedAt || row.createdAt }))
    ].sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt));
    return res.json({ success: true, data: items.slice(skip, skip + limit).map(row => ({ category: row.category, amount: centsToUsd(row.amountCents), currency: "USD", status: "paid", completedAt: row.completedAt })), total: items.length, pagination: { page, limit, total: items.length, pages: Math.ceil(items.length / limit) } });
  } catch (error) {
    console.error("Founder completed withdrawals read failed:", error.message);
    return res.status(503).json({ success: false, message: "Completed withdrawals are temporarily unavailable." });
  }
});

router.post("/members/:memberId/picture/signature", csrfProtection, (req, res) => {
  if (!validId(req.params.memberId)) return res.status(400).json({ success: false, message: "Invalid member reference." });
  const size = Number(req.body?.size);
  const fileName = typeof req.body?.originalName === "string" ? req.body.originalName : "";
  const mimeType = typeof req.body?.type === "string" ? req.body.type.toLowerCase() : "";
  if (!Number.isSafeInteger(size) || size < 1 || size > 3 * 1024 * 1024 ||
      !new Set(["image/jpeg", "image/png", "image/webp"]).has(mimeType) || !/\.(jpe?g|png|webp)$/i.test(fileName)) {
    return res.status(400).json({ success: false, message: "Choose a JPEG, PNG, or WebP image no larger than 3 MB." });
  }
  if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
    return res.status(503).json({ success: false, message: "Profile-picture storage is not configured." });
  }
  const params = {
    timestamp: Math.floor(Date.now() / 1000),
    public_id: `primetask-workspace/profiles/${String(req.params.memberId)}_${crypto.randomUUID()}`,
    overwrite: false,
    allowed_formats: "jpg,png,webp"
  };
  try {
    return res.json({ success: true, cloudName: process.env.CLOUDINARY_CLOUD_NAME, apiKey: process.env.CLOUDINARY_API_KEY, signature: cloudinary.utils.api_sign_request(params, process.env.CLOUDINARY_API_SECRET), params });
  } catch (error) {
    return res.status(502).json({ success: false, message: "Could not authorize the image upload." });
  }
});

router.post("/members/:memberId/picture/complete", csrfProtection, async (req, res) => {
  if (!validId(req.params.memberId)) return res.status(400).json({ success: false, message: "Invalid member reference." });
  const memberId = String(req.params.memberId);
  const publicId = req.body?.publicId;
  const expected = new RegExp(`^primetask-workspace/profiles/${memberId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}_[0-9a-f-]{36}$`, "i");
  if (typeof publicId !== "string" || !expected.test(publicId)) return res.status(400).json({ success: false, message: "Invalid profile-picture asset reference." });
  if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
    return res.status(503).json({ success: false, message: "Profile-picture storage is not configured." });
  }
  let accepted = false;
  try {
    const asset = await cloudinary.api.resource(publicId, { resource_type: "image", type: "upload" });
    if (asset.public_id !== publicId || asset.resource_type !== "image" || asset.type !== "upload" ||
        !new Set(["jpg", "jpeg", "png", "webp"]).has(String(asset.format || "").toLowerCase()) ||
        !Number.isSafeInteger(Number(asset.bytes)) || Number(asset.bytes) < 1 || Number(asset.bytes) > 3 * 1024 * 1024 ||
        typeof asset.secure_url !== "string" || !asset.secure_url.startsWith(`https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/`)) {
      return res.status(422).json({ success: false, message: "Cloudinary image verification failed." });
    }
    const member = await User.findOne({ _id: memberId, role: "user" }).select("+profilePicturePublicId");
    if (!member) return res.status(404).json({ success: false, message: "Member not found." });
    const previousPublicId = member.profilePicturePublicId;
    member.profilePictureUrl = asset.secure_url;
    member.profilePicturePublicId = asset.public_id;
    await member.save();
    accepted = true;
    if (previousPublicId) await cloudinary.uploader.destroy(previousPublicId, { resource_type: "image", invalidate: true }).catch(() => {});
    await FounderAuditLog.create({ actorUserId: req.user._id, targetUserId: member._id, action: "leaderboard.member.picture.update", reason: "Founder updated the member profile picture.", ipAddress: req.ip });
    return res.json({ success: true, profilePictureUrl: member.profilePictureUrl });
  } catch (error) {
    console.error("Founder leaderboard picture update failed:", error.message);
    return res.status(503).json({ success: false, message: "Member profile picture could not be updated." });
  } finally {
    if (!accepted) await cloudinary.uploader.destroy(publicId, { resource_type: "image", invalidate: true }).catch(() => {});
  }
});

router.get("/members/:memberId/history", async (req, res) => {
  if (!validId(req.params.memberId)) return res.status(400).json({ success: false, message: "Invalid member reference." });
  const { page, limit, skip } = pageParams(req.query);
  const filter = { userId: req.params.memberId };
  if (["main", "transcription", "noteTaking"].includes(req.query.category)) filter.walletCategory = req.query.category;
  const from = req.query.from ? new Date(req.query.from) : null;
  const to = req.query.to ? new Date(req.query.to) : null;
  if ((req.query.from && Number.isNaN(from.getTime())) || (req.query.to && Number.isNaN(to.getTime())) || (from && to && from > to)) {
    return res.status(400).json({ success: false, message: "Provide a valid date range." });
  }
  if (from && !Number.isNaN(from.getTime())) filter.createdAt = { ...(filter.createdAt || {}), $gte: from };
  if (to && !Number.isNaN(to.getTime())) filter.createdAt = { ...(filter.createdAt || {}), $lte: to };
  try {
    const dateFilter = filter.createdAt ? { createdAt: filter.createdAt } : {};
    const selectedCategory = req.query.category;
    const [main, transcription, noteTaking] = await Promise.all([
      !selectedCategory || selectedCategory === "main" ? WalletTransaction.find({ userId: req.params.memberId, ...dateFilter }).sort({ createdAt: -1 }).populate("createdByFounderId", "firstName lastName").populate("createdByAdminId", "firstName lastName").lean() : [],
      !selectedCategory || selectedCategory === "transcription" ? TranscriptionWalletTransaction.find({ userId: req.params.memberId, ...dateFilter }).sort({ createdAt: -1 }).populate("createdByFounderId", "firstName lastName").lean() : [],
      !selectedCategory || selectedCategory === "noteTaking" ? NotesTransaction.find({ userId: req.params.memberId, ...dateFilter }).sort({ createdAt: -1 }).populate("createdByFounderId", "firstName lastName").lean() : []
    ]);
    const transactions = [
      ...main.map(row => ({ category: "main", ...row })),
      ...transcription.map(row => ({ category: "transcription", ...row })),
      ...noteTaking.map(row => ({ category: "noteTaking", ...row }))
    ].filter(row => !selectedCategory || row.category === selectedCategory)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const filtered = transactions.slice(skip, skip + limit).map(row => ({
      category: row.category,
      type: row.type,
      status: row.status || "recorded",
      amountCents: Math.abs(Number(row.amountCents || 0)),
      direction: row.adjustmentDirection || null,
      previousBalanceCents: row.adjustmentBeforeCents ?? null,
      newBalanceCents: row.adjustmentAfterCents ?? null,
      reason: row.adjustmentReason || row.description || "",
      performedBy: [row.createdByFounderId?.firstName, row.createdByFounderId?.lastName].filter(Boolean).join(" ") || [row.createdByAdminId?.firstName, row.createdByAdminId?.lastName].filter(Boolean).join(" ") || (row.adjustmentDirection ? "Recorded adjustment" : "System transaction"),
      createdAt: row.createdAt
    }));
    return res.json({ success: true, data: filtered, pagination: { page, limit, total: transactions.length, pages: Math.ceil(transactions.length / limit) } });
  } catch (error) {
    console.error("Founder wallet transaction history failed:", error.message);
    return res.status(503).json({ success: false, message: "Wallet transaction history is temporarily unavailable." });
  }
});

router.post("/snapshots", csrfProtection, async (req, res) => {
  try {
    const config = await getConfig();
    const entries = await buildEntries({ query: req.query.q, includeHidden: false });
    const publicEntries = entries.map(entry => toPublicEntry(entry, entry.position));
    const [snapshot] = await LeaderboardSnapshot.create([{
      createdByFounderId: req.user._id,
      reason: clean(req.body?.reason, 500) || "Founder ranking snapshot",
      leaderboardEnabled: Boolean(config.enabled),
      leaderboardPublished: Boolean(config.published),
      entries: publicEntries,
      memberCount: publicEntries.length
    }]);
    await FounderAuditLog.create({ actorUserId: req.user._id, action: "leaderboard.snapshot.create", reason: snapshot.reason, after: { memberCount: snapshot.memberCount }, ipAddress: req.ip });
    return res.status(201).json({ success: true, snapshot: { id: String(snapshot._id), createdAt: snapshot.createdAt, memberCount: snapshot.memberCount } });
  } catch (error) {
    console.error("Founder leaderboard snapshot failed:", error.message);
    return res.status(503).json({ success: false, message: "Ranking snapshot could not be preserved." });
  }
});

router.get("/snapshots", async (req, res) => {
  try {
    const { page, limit, skip } = pageParams(req.query);
    const [snapshots, total] = await Promise.all([
      LeaderboardSnapshot.find({}).sort({ createdAt: -1 }).skip(skip).limit(limit).select("reason leaderboardEnabled leaderboardPublished memberCount createdAt createdByFounderId").lean(),
      LeaderboardSnapshot.countDocuments({})
    ]);
    return res.json({ success: true, data: snapshots, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch (error) {
    console.error("Founder leaderboard snapshot history failed:", error.message);
    return res.status(503).json({ success: false, message: "Ranking history is temporarily unavailable." });
  }
});

router.get("/snapshots/:snapshotId", async (req, res) => {
  if (!validId(req.params.snapshotId)) return res.status(400).json({ success: false, message: "Invalid snapshot reference." });
  const snapshot = await LeaderboardSnapshot.findById(req.params.snapshotId).lean();
  if (!snapshot) return res.status(404).json({ success: false, message: "Ranking snapshot not found." });
  return res.json({ success: true, snapshot });
});

const memberRouter = express.Router();
function avatarTokenFor(memberId) {
  const key = crypto.createHash("sha256").update(String(process.env.JWT_SECRET || "")).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(String(memberId), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url");
}

function memberIdFromAvatarToken(token) {
  try {
    const payload = Buffer.from(String(token), "base64url");
    if (payload.length < 29 || payload.length > 256) return null;
    const key = crypto.createHash("sha256").update(String(process.env.JWT_SECRET || "")).digest();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, payload.subarray(0, 12));
    decipher.setAuthTag(payload.subarray(12, 28));
    const value = Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString("utf8");
    return validId(value) ? value : null;
  } catch (_) {
    return null;
  }
}

memberRouter.get("/avatar/:token", require("../middleware/requireAuth"), async (req, res) => {
  const memberId = memberIdFromAvatarToken(req.params.token);
  if (!memberId) return res.sendStatus(404);
  try {
    const config = await getConfig();
    if (!config.enabled || !config.published) return res.sendStatus(404);
    const setting = await LeaderboardMemberSetting.findOne({ userId: memberId }).select("visible").lean();
    if (setting?.visible === false) return res.sendStatus(404);
    const member = await User.findOne({ _id: memberId, role: "user", status: "active" }).select("profilePictureUrl").lean();
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    if (!member?.profilePictureUrl || !cloudName) return res.sendStatus(404);
    const imageUrl = new URL(member.profilePictureUrl);
    if (imageUrl.protocol !== "https:" || imageUrl.hostname !== "res.cloudinary.com" || !imageUrl.pathname.startsWith(`/${cloudName}/`)) return res.sendStatus(404);
    const image = await fetch(imageUrl, { redirect: "error", signal: AbortSignal.timeout(5000) });
    if (!image.ok || !/^image\/(?:jpeg|png|webp)$/.test(image.headers.get("content-type") || "")) return res.sendStatus(404);
    res.set("Content-Type", image.headers.get("content-type"));
    res.set("Cache-Control", "private, max-age=300");
    res.set("X-Content-Type-Options", "nosniff");
    return res.status(200).send(Buffer.from(await image.arrayBuffer()));
  } catch (error) {
    console.error("Leaderboard avatar proxy failed:", error.message);
    return res.sendStatus(404);
  }
});

memberRouter.get("/", require("../middleware/requireAuth"), async (req, res) => {
  try {
    const config = await getConfig();
    if (!config.enabled || !config.published) return res.json({ success: true, published: false, entries: [], me: null });
    const entries = await buildEntries({ includeHidden: false });
    const search = clean(req.query.q, 120).toLocaleLowerCase();
    const visibleEntries = search ? entries.filter(entry => entry.fullName.toLocaleLowerCase().includes(search)) : entries;
    const { page, limit, skip } = pageParams(req.query);
    const publicRows = visibleEntries.map(entry => ({
      ...toPublicEntry(entry, entry.position),
      profilePictureUrl: entry.profilePictureUrl ? `/api/leaderboard/avatar/${avatarTokenFor(entry.memberId)}` : null
    }));
    const selfIndex = entries.findIndex(entry => entry.memberId === String(req.user._id));
    const self = selfIndex < 0 ? null : entries[selfIndex];
    const me = self ? {
      ...toPublicEntry(self, self.position),
      profilePictureUrl: self.profilePictureUrl ? `/api/leaderboard/avatar/${avatarTokenFor(self.memberId)}` : null
    } : null;
    return res.json({ success: true, published: true, entries: publicRows.slice(skip, skip + limit), me, pagination: { page, limit, total: publicRows.length, pages: Math.ceil(publicRows.length / limit) } });
  } catch (error) {
    console.error("Member leaderboard read failed:", error.message);
    return res.status(503).json({ success: false, message: "Leaderboard data is temporarily unavailable." });
  }
});

module.exports = { founderRouter: router, memberRouter };