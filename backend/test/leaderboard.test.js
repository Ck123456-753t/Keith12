"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const {
  POINTS_PER_USD,
  applyWalletAdjustment,
  buildLeaderboardEntry,
  centsToPoints,
  completedWithdrawalCents,
  orderEntries,
  parseUsdCents,
  topEntriesByPoints,
  toPublicEntry
} = require("../src/services/leaderboardService");
const WalletTransaction = require("../src/models/WalletTransaction");
const TranscriptionWalletTransaction = require("../src/models/TranscriptionWalletTransaction");
const NotesTransaction = require("../src/models/NotesTransaction");
const LeaderboardMemberSetting = require("../src/models/LeaderboardMemberSetting");
const LeaderboardSnapshot = require("../src/models/LeaderboardSnapshot");
const FounderWalletAdjustment = require("../src/models/FounderWalletAdjustment");
const { founderRouter, memberRouter } = require("../src/routes/leaderboard");
const { csrfProtection } = require("../src/middleware/requireFounderAuth");

test("universal points conversion is exact for $1 and $100", () => {
  assert.equal(POINTS_PER_USD, 16);
  assert.equal(centsToPoints(100), 16);
  assert.equal(centsToPoints(10000), 1600);
});

test("all wallet categories use the same conversion and total excludes withdrawals", () => {
  const entry = buildLeaderboardEntry({
    user: { _id: "member-1", firstName: "Taylor", lastName: "Member" },
    mainCents: 10000,
    transcriptionCents: 5000,
    noteTakingCents: 2500,
    withdrawalCents: 7500,
    settings: { showWithdrawals: true }
  });
  assert.deepEqual(entry.wallets, {
    main: { usd: 100, points: 1600 },
    transcription: { usd: 50, points: 800 },
    noteTaking: { usd: 25, points: 400 }
  });
  assert.equal(entry.totalPoints, 2800);
  assert.deepEqual(entry.totalWithdrawals, { usd: 75, points: 1200 });
});

test("null, missing, blank and zero wallets are omitted", () => {
  const entry = buildLeaderboardEntry({
    user: { firstName: "No", lastName: "Balance" },
    mainCents: 0,
    transcriptionCents: null,
    noteTakingCents: undefined,
    withdrawalCents: 0
  });
  assert.deepEqual(entry.wallets, {});
  assert.equal(entry.totalPoints, 0);
  assert.equal(entry.totalWithdrawals, null);
});

test("withdrawals include only paid records and never affect available points", () => {
  const withdrawn = completedWithdrawalCents([
    { status: "paid", amountCents: 1000 },
    { status: "pending_review", amountCents: 5000 },
    { status: "processing", amountCents: 9000 },
    { status: "failed", amountCents: 2000 },
    { status: "rejected", amountCents: 3000 },
    { status: "reversed", amountCents: 4000 }
  ]);
  assert.equal(withdrawn, 1000);
  const entry = buildLeaderboardEntry({ user: { firstName: "A", lastName: "B" }, mainCents: 300, withdrawalCents: withdrawn, settings: { showWithdrawals: true } });
  assert.equal(entry.totalPoints, 48);
  assert.equal(entry.totalWithdrawals.points, 160);
});

test("public entry excludes internal IDs and withdrawal details are hidden by default", () => {
  const entry = buildLeaderboardEntry({ user: { _id: "private-id", firstName: "Test", lastName: "Member" }, mainCents: 100, withdrawalCents: 5000 });
  const view = toPublicEntry(entry, 1);
  assert.equal(view.memberId, undefined);
  assert.equal(view.totalWithdrawals, null);
  assert.equal(view.email, undefined);
  assert.equal(view.position, 1);
});

test("USD parsing uses integer cents and rejects invalid/zero values", () => {
  assert.equal(parseUsdCents("12.34"), 1234);
  assert.equal(parseUsdCents("0.01"), 1);
  assert.equal(parseUsdCents("0"), null);
  assert.equal(parseUsdCents("1.234"), null);
  assert.equal(parseUsdCents("-1"), null);
});

test("manual ranking positions and featured members affect ordering", () => {
  const ranked = orderEntries([
    { fullName: "A", totalPoints: 900, featured: false, manualRank: null },
    { fullName: "B", totalPoints: 100, featured: true, manualRank: null },
    { fullName: "C", totalPoints: 5, featured: false, manualRank: 1 }
  ]);
  assert.deepEqual(ranked.map(entry => entry.fullName), ["C", "B", "A"]);
  const outOfRange = orderEntries([
    { fullName: "Auto", totalPoints: 999, featured: false, manualRank: null },
    { fullName: "Manual last", totalPoints: 1, featured: false, manualRank: 99 }
  ]);
  assert.deepEqual(outOfRange.map(entry => entry.fullName), ["Auto", "Manual last"]);
});

test("public top-three ranking uses points only and ignores Founder featured/manual ordering", () => {
  const ranked = topEntriesByPoints([
    { memberId: "featured-low", fullName: "Featured Low", totalPoints: 50, featured: true, manualRank: 1 },
    { memberId: "high-a", fullName: "High A", totalPoints: 900, featured: false, manualRank: null },
    { memberId: "high-b", fullName: "High B", totalPoints: 800, featured: false, manualRank: null },
    { memberId: "high-c", fullName: "High C", totalPoints: 700, featured: false, manualRank: null },
    { memberId: "low", fullName: "Low", totalPoints: 10, featured: false, manualRank: null }
  ]);
  assert.deepEqual(ranked.map(entry => [entry.memberId, entry.position]), [
    ["high-a", 1], ["high-b", 2], ["high-c", 3]
  ]);
  assert.equal(topEntriesByPoints(ranked, 2).length, 2);
});

test("wallet adjustment validates Founder operation inputs and refuses missing reason", async () => {
  await assert.rejects(applyWalletAdjustment({
    userId: "507f1f77bcf86cd799439011",
    founderId: "507f1f77bcf86cd799439012",
    category: "main",
    direction: "credit",
    amountCents: 100,
    reason: " ",
    idempotencyKey: "test-adjustment-123",
    walletDefinitions: {},
    mongooseInstance: mongoose
  }), error => error.code === "ADJUSTMENT_REASON_REQUIRED" && error.statusCode === 400);
});

test("Founder adjustment rejects a debit that exceeds the balance", async () => {
  const definition = {
    walletModel: { findOne: () => ({ session: async () => ({ availableBalanceCents: 0 }) }) },
    transactionModel: { create: async () => { throw new Error("must not reach ledger"); }, exists: async () => null }
  };
  const mongo = { startSession: async () => ({
    withTransaction: async callback => callback(),
    endSession: async () => {}
  }) };
  await assert.rejects(applyWalletAdjustment({
    userId: "507f1f77bcf86cd799439011",
    founderId: "507f1f77bcf86cd799439012",
    category: "main",
    direction: "debit",
    amountCents: 100,
    reason: "Correct member balance",
    idempotencyKey: "test-adjustment-456",
    walletDefinitions: { main: definition },
    mongooseInstance: mongo
  }), error => error.code === "INSUFFICIENT_BALANCE" && error.statusCode === 400);
});

test("unsupported Mongo transaction deployments reject adjustments without changing wallets", async () => {
  let writes = 0;
  const definition = {
    walletModel: {
      findOne: () => ({ session: async () => ({ availableBalanceCents: 500 }) }),
      findOneAndUpdate: async () => { writes += 1; }
    },
    transactionModel: { create: async () => { writes += 1; }, exists: async () => null }
  };
  const mongo = {
    startSession: async () => ({
      withTransaction: async () => { throw new Error("Transaction numbers are only allowed on a replica set member or mongos"); },
      endSession: async () => {}
    })
  };
  await assert.rejects(applyWalletAdjustment({
    userId: "507f1f77bcf86cd799439011",
    founderId: "507f1f77bcf86cd799439012",
    category: "main",
    direction: "credit",
    amountCents: 100,
    reason: "Correct member balance",
    idempotencyKey: "transaction-error-123",
    walletDefinitions: { main: definition },
    mongooseInstance: mongo
  }), error => error.code === "TRANSACTIONS_REQUIRED" && error.statusCode === 503);
  assert.equal(writes, 0);
});

test("existing and extended ledger schemas validate Founder adjustments", async () => {
  const id = "507f1f77bcf86cd799439011";
  const main = new WalletTransaction({
    userId: id, type: "adjustment", amountCents: 100, status: "completed", reference: "FOUNDER-main-12345678",
    createdByFounderId: id, idempotencyKey: "main-key-12345678", walletCategory: "main",
    adjustmentDirection: "credit", adjustmentBeforeCents: 0, adjustmentAfterCents: 100, adjustmentReason: "Correction"
  });
  const transcription = new TranscriptionWalletTransaction({
    userId: id, type: "adjustment", amountCents: 100, status: "completed", reference: "FOUNDER-trans-12345678",
    createdByFounderId: id, idempotencyKey: "trans-key-12345678", walletCategory: "transcription",
    adjustmentDirection: "credit", adjustmentBeforeCents: 0, adjustmentAfterCents: 100, adjustmentReason: "Correction"
  });
  const notes = new NotesTransaction({
    userId: id, walletId: id, type: "admin_adjustment", amountCents: -100, reference: "FOUNDER-notes-12345678",
    createdByFounderId: id, idempotencyKey: "notes-key-12345678", walletCategory: "noteTaking",
    adjustmentDirection: "debit", adjustmentBeforeCents: 200, adjustmentAfterCents: 100, adjustmentReason: "Correction"
  });
  await Promise.all([main.validate(), transcription.validate(), notes.validate()]);
});

test("visibility defaults, withdrawal privacy, and immutable snapshot fields are modeled", () => {
  const setting = new LeaderboardMemberSetting({ userId: "507f1f77bcf86cd799439011" });
  assert.equal(setting.visible, true);
  assert.equal(setting.featured, false);
  assert.equal(setting.showWithdrawals, false);
  assert.equal(LeaderboardSnapshot.schema.path("entries").options.immutable, true);
  assert.equal(FounderWalletAdjustment.schema.indexes().some(([fields, options]) =>
    fields.founderId === 1 && fields.idempotencyKey === 1 && options.unique === true), true);
});

test("withdrawal privacy is applied to the public entry without changing the available points", () => {
  const privateEntry = buildLeaderboardEntry({
    user: { firstName: "Private", lastName: "Member" },
    mainCents: 1000,
    withdrawalCents: 5000,
    settings: { showWithdrawals: false }
  });
  const publicEntry = buildLeaderboardEntry({
    user: { firstName: "Public", lastName: "Member" },
    mainCents: 1000,
    withdrawalCents: 5000,
    settings: { showWithdrawals: true }
  });
  assert.equal(privateEntry.totalPoints, publicEntry.totalPoints);
  assert.equal(privateEntry.totalWithdrawals, null);
  assert.deepEqual(publicEntry.totalWithdrawals, { usd: 50, points: 800 });
});

test("leaderboard display names do not require changing the source account object", () => {
  const user = { _id: "member-one", firstName: "Account", lastName: "Name", username: "account-name" };
  const entry = buildLeaderboardEntry({
    user,
    mainCents: 100,
    settings: { displayFirstName: "Public", displayLastName: "Display" }
  });
  assert.equal(entry.fullName, "Public Display");
  assert.equal(user.firstName, "Account");
  assert.equal(user.username, "account-name");
});

test("Founder management router is Founder-guarded and member reads require authentication", () => {
  assert.equal(founderRouter.stack[0].name, "requireFounderAuth");
  const memberRead = memberRouter.stack.find(layer => layer.route?.path === "/" && layer.route.methods.get);
  assert.ok(memberRead);
  assert.equal(memberRead.route.stack[0].name, "requireAuth");
});

test("Founder CSRF middleware rejects missing tokens and accepts the matching double-submit token", () => {
  function responseRecorder() {
    return {
      statusCode: 200,
      payload: null,
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.payload = payload; return this; }
    };
  }
  const base = { method: "PATCH", get: () => undefined };
  const blocked = responseRecorder();
  let called = false;
  csrfProtection({ ...base, cookies: {} }, blocked, () => { called = true; });
  assert.equal(blocked.statusCode, 403);
  assert.equal(called, false);

  const token = "a".repeat(40);
  const allowed = responseRecorder();
  csrfProtection({ ...base, cookies: { ptw_founder_csrf: token }, get: () => token }, allowed, () => { called = true; });
  assert.equal(allowed.statusCode, 200);
  assert.equal(called, true);
});

test("Founder adjustment idempotency collision rejects before wallet/session mutation", async () => {
  let sessions = 0;
  const definition = {
    requestModel: { exists: async () => ({ _id: "already-processed" }) },
    walletModel: { findOne: () => { throw new Error("wallet must not be read"); } },
    transactionModel: { exists: async () => null }
  };
  await assert.rejects(applyWalletAdjustment({
    userId: "507f1f77bcf86cd799439011",
    founderId: "507f1f77bcf86cd799439012",
    category: "main",
    direction: "credit",
    amountCents: 100,
    reason: "Correction",
    idempotencyKey: "duplicate-request-123",
    walletDefinitions: { main: definition },
    mongooseInstance: { startSession: async () => { sessions += 1; throw new Error("must not start"); } }
  }), error => error.code === "DUPLICATE_ADJUSTMENT" && error.statusCode === 409);
  assert.equal(sessions, 0);
});