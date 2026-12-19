"use strict";

const { test, before, after, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET = "ptw-founder-hq-test-secret-only-123456789";

const User = require("../src/models/User");
const MinuteWallet = require("../src/models/TranscriptionMinuteWallet");
const MinuteTransaction = require("../src/models/TranscriptionMinuteTransaction");
const FounderAudit = require("../src/models/FounderAuditLog");
const ReferralHistory = require("../src/models/FounderReferralHistory");
const FounderSession = require("../src/models/FounderSession");
const deviceAccess = require("../src/services/deviceAccessService");
const securityEventChain = require("../src/services/securityEventChainService");
const mongoose = require("mongoose");
const founderRoutes = require("../src/routes/founder");

const founderId = "507f1f77bcf86cd799439011";
const memberId = "507f1f77bcf86cd799439012";
const parentId = "507f1f77bcf86cd799439013";
const originals = {
  userFindById: User.findById,
  userFindOne: User.findOne,
  userFindOneAndUpdate: User.findOneAndUpdate,
  minuteFindOne: MinuteWallet.findOne,
  minuteFindOneAndUpdate: MinuteWallet.findOneAndUpdate,
  minuteTxCreate: MinuteTransaction.create,
  auditCreate: FounderAudit.create,
  referralCreate: ReferralHistory.create,
  sessionFindOne: FounderSession.findOne,
  sessionFind: FounderSession.find,
  sessionUpdateOne: FounderSession.updateOne,
  authorizeRequestDevice: deviceAccess.authorizeRequestDevice,
  recordSecurityEvent: securityEventChain.recordSecurityEvent,
  startSession: mongoose.startSession
};

let server;
let baseUrl;
let role;
let minuteBalance;
let capturedTransactions;
let capturedAudits;
let capturedReferrals;
let userLookup;
let founderProfile;
let walletUpdateCount;
let sessionActive;
let sessionHistory;

function tokenFor({ issuer = "primetask-founder-hq", audience = "primetask-founder-hq" } = {}) {
  return jwt.sign({ sub: founderId, sv: 0, jti: "founder-session-test-id" }, process.env.JWT_SECRET, {
    expiresIn: "5m", issuer, audience
  });
}

function headers({ authenticated = true, csrf = true } = {}) {
  const pairs = [];
  if (authenticated) pairs.push(`ptw_founder_session=${tokenFor()}`);
  if (csrf) pairs.push("ptw_founder_csrf=founder-test-csrf-token-123456789012345");
  return {
    Cookie: pairs.join("; "),
    ...(csrf ? { "x-founder-csrf": "founder-test-csrf-token-123456789012345" } : {})
  };
}

async function request(path, { method = "GET", body, authenticated = true, csrf = true } = {}) {
  const response = await fetch(`${baseUrl}/api/founder${path}`, {
    method,
    headers: { ...headers({ authenticated, csrf }), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  return { response, body: await response.json() };
}

function queryResult(value) {
  return { select() { return this; }, session() { return Promise.resolve(value); } };
}

before(async () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/founder", founderRoutes);
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
  role = "founder";
  minuteBalance = 50;
  capturedTransactions = [];
  capturedAudits = [];
  capturedReferrals = [];
  walletUpdateCount = 0;
  sessionActive = true;
  sessionHistory = [{ createdAt: new Date(), lastSeenAt: new Date(), expiresAt: new Date(Date.now() + 60_000), revokedAt: null }];
  userLookup = new Map();
  founderProfile = {
    _id: founderId, role: "founder", status: "active", sessionVersion: 0,
    firstName: "Founder", lastName: "Test", username: "founder", email: "founder@example.test",
    phone: "+15551234567", profilePictureUrl: "https://res.cloudinary.com/test/image/upload/founder.png",
    profilePicturePublicId: null, createdAt: new Date("2024-01-01T00:00:00.000Z"),
    save: async function save() { return this; }
  };
  User.findById = id => {
    if (String(id) !== founderId) {
      return {
        select() { return this; },
        session: async () => userLookup.get(String(id)) || null
      };
    }
    founderProfile.role = role;
    return { select: async () => founderProfile };
  };
  User.findOne = filter => {
    const id = String(filter._id);
    return queryResult(userLookup.get(id) || (id === memberId
      ? { _id: memberId, role: "user", referredBy: null }
      : id === parentId ? { _id: parentId, role: "user", referredBy: null } : null));
  };
  User.findOneAndUpdate = async (_filter, update) => {
    walletUpdateCount++;
    return { _id: memberId, referredBy: update.$set.referredBy };
  };
  MinuteWallet.findOne = () => ({ session: async () => ({ _id: "507f1f77bcf86cd799439014", userId: memberId, availableMinutes: minuteBalance }) });
  MinuteWallet.findOneAndUpdate = async (_filter, update) => {
    walletUpdateCount++;
    minuteBalance += update.$inc.availableMinutes;
    return { _id: "507f1f77bcf86cd799439014", userId: memberId, availableMinutes: minuteBalance };
  };
  MinuteTransaction.create = async records => { capturedTransactions.push(...records); return records; };
  FounderAudit.create = async (recordsOrRecord) => {
    const records = Array.isArray(recordsOrRecord) ? recordsOrRecord : [recordsOrRecord];
    capturedAudits.push(...records);
    return records;
  };
  ReferralHistory.create = async records => { capturedReferrals.push(...records); return records; };
  FounderSession.findOne = () => ({ select: async () => sessionActive ? ({ _id: "507f1f77bcf86cd799439015", lastSeenAt: new Date() }) : null });
  FounderSession.find = () => ({
    sort() { return this; }, limit() { return this; }, select() { return this; },
    lean: async () => sessionHistory
  });
  FounderSession.updateOne = async filter => {
    if (filter.tokenId === "founder-session-test-id") sessionActive = false;
    return { modifiedCount: 1 };
  };
  deviceAccess.authorizeRequestDevice = async () => ({ allowed: true });
  securityEventChain.recordSecurityEvent = async () => ({ success: true });
  mongoose.startSession = async () => ({
    withTransaction: async callback => callback(),
    endSession: async () => {}
  });
});

afterEach(() => {
  User.findById = originals.userFindById;
  User.findOne = originals.userFindOne;
  User.findOneAndUpdate = originals.userFindOneAndUpdate;
  MinuteWallet.findOne = originals.minuteFindOne;
  MinuteWallet.findOneAndUpdate = originals.minuteFindOneAndUpdate;
  MinuteTransaction.create = originals.minuteTxCreate;
  FounderAudit.create = originals.auditCreate;
  ReferralHistory.create = originals.referralCreate;
  FounderSession.findOne = originals.sessionFindOne;
  FounderSession.find = originals.sessionFind;
  FounderSession.updateOne = originals.sessionUpdateOne;
  deviceAccess.authorizeRequestDevice = originals.authorizeRequestDevice;
  securityEventChain.recordSecurityEvent = originals.recordSecurityEvent;
  mongoose.startSession = originals.startSession;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
});

test("Founder session is separate and protected APIs reject missing authentication", async () => {
  const missing = await request("/auth/session", { authenticated: false, csrf: false });
  assert.equal(missing.response.status, 401);

  const wrongAudienceToken = jwt.sign({ sub: founderId, sv: 0, jti: "founder-session-test-id" }, process.env.JWT_SECRET, {
    expiresIn: "5m", issuer: "primetask-workspace", audience: "primetask-workspace-users"
  });
  const rejected = await fetch(`${baseUrl}/api/founder/auth/session`, { headers: { Cookie: `ptw_session=${wrongAudienceToken}` } });
  assert.equal(rejected.status, 401);
});

test("Founder authorization requires the exact database founder role, not admin", async () => {
  role = "admin";
  const { response, body } = await request("/auth/session");
  assert.equal(response.status, 403);
  assert.equal(body.success, false);
});

test("active Founder can access a separate Founder session", async () => {
  const { response, body } = await request("/auth/session");
  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.founder.title, "Founder");
  assert.equal(body.founder.username, "founder");
  assert.equal(body.founder.profilePictureUrl, founderProfile.profilePictureUrl);
});

test("Founder profile returns identity and updates only editable profile fields", async () => {
  const loaded = await request("/profile");
  assert.equal(loaded.response.status, 200);
  assert.equal(loaded.body.profile.username, "founder");
  assert.equal(loaded.body.profile.profilePictureUrl, founderProfile.profilePictureUrl);

  const updated = await request("/profile", {
    method: "PATCH", body: { firstName: "Updated", lastName: "Founder", phone: "+15559876543" }
  });
  assert.equal(updated.response.status, 200);
  assert.equal(updated.body.profile.firstName, "Updated");
  assert.equal(updated.body.profile.phone, "+15559876543");

  const rejected = await request("/profile", { method: "PATCH", body: { username: "impersonator" } });
  assert.equal(rejected.response.status, 400);
  assert.equal(founderProfile.username, "founder");
});

test("Founder profile picture mutation endpoints require CSRF protection", async () => {
  for (const [path, method, body] of [
    ["/profile/picture/signature", "POST", { size: 10, type: "image/png", originalName: "avatar.png" }],
    ["/profile/picture/complete", "POST", { publicId: "invalid" }],
    ["/profile/picture", "DELETE", undefined]
  ]) {
    const { response } = await request(path, { method, body, csrf: false });
    assert.equal(response.status, 403);
  }
});

test("revoked Founder session is rejected server-side", async () => {
  sessionActive = false;
  const { response, body } = await request("/auth/session");
  assert.equal(response.status, 401);
  assert.match(body.message, /revoked or expired/i);
});

test("security view returns persisted Founder session history", async () => {
  const { response, body } = await request("/security/sessions");
  assert.equal(response.status, 200);
  assert.equal(body.sessions.length, 1);
  assert.ok(body.sessions[0].expiresAt);
});

test("logout revokes the persisted Founder session before clearing cookies", async () => {
  const { response, body } = await request("/auth/logout", { method: "POST" });
  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  const afterLogout = await request("/auth/session");
  assert.equal(afterLogout.response.status, 401);
  assert.match(afterLogout.body.message, /revoked or expired/i);
});

test("minute adjustment requires CSRF, reason, and valid positive whole minutes", async () => {
  const noCsrf = await request(`/minutes/${memberId}/adjust`, {
    method: "POST", csrf: false, body: { amount: 5, direction: "credit", reason: "Valid adjustment reason" }
  });
  assert.equal(noCsrf.response.status, 403);

  const badAmount = await request(`/minutes/${memberId}/adjust`, {
    method: "POST", body: { amount: -1, direction: "credit", reason: "Valid adjustment reason" }
  });
  assert.equal(badAmount.response.status, 400);
  assert.equal(walletUpdateCount, 0);
});

test("minute credit commits balance, ledger and Founder audit together", async () => {
  const { response, body } = await request(`/minutes/${memberId}/adjust`, {
    method: "POST", body: { amount: 12, direction: "credit", reason: "Verified correction" }
  });
  assert.equal(response.status, 200);
  assert.deepEqual(body.adjustment, { userId: memberId, previousBalance: 50, newBalance: 62, direction: "credit", amount: 12 });
  assert.equal(minuteBalance, 62);
  assert.equal(capturedTransactions.length, 1);
  assert.equal(capturedTransactions[0].type, "admin_adjustment");
  assert.equal(capturedTransactions[0].createdByAdminId, undefined);
  assert.equal(capturedAudits.length, 1);
  assert.equal(String(capturedAudits[0].actorUserId), founderId);
  assert.equal(capturedAudits[0].before.availableMinutes, 50);
  assert.equal(capturedAudits[0].after.availableMinutes, 62);
});

test("minute debit cannot create a negative balance", async () => {
  const { response } = await request(`/minutes/${memberId}/adjust`, {
    method: "POST", body: { amount: 51, direction: "debit", reason: "Correct incorrect balance" }
  });
  assert.equal(response.status, 400);
  assert.equal(minuteBalance, 50);
  assert.equal(walletUpdateCount, 0);
  assert.equal(capturedTransactions.length, 0);
});

test("upline changes preserve Founder-attributed history", async () => {
  const { response, body } = await request(`/uplines/${memberId}`, {
    method: "POST", body: { uplineId: parentId, reason: "Member requested correction" }
  });
  assert.equal(response.status, 200);
  assert.equal(body.relationship.newUplineId, parentId);
  assert.equal(capturedReferrals.length, 1);
  assert.equal(String(capturedReferrals[0].changedByFounderId), founderId);
  assert.equal(capturedReferrals[0].reason, "Member requested correction");
  assert.equal(capturedAudits[0].action, "upline.adjust");
});

test("upline changes reject a referral loop before writing", async () => {
  userLookup.set(memberId, { _id: memberId, role: "user", referredBy: null });
  userLookup.set(parentId, { _id: parentId, role: "user", referredBy: memberId });
  const { response } = await request(`/uplines/${memberId}`, {
    method: "POST", body: { uplineId: parentId, reason: "Attempted circular referral" }
  });
  assert.equal(response.status, 400);
  assert.equal(walletUpdateCount, 0);
  assert.equal(capturedReferrals.length, 0);
  assert.equal(capturedAudits.length, 0);
});

test("wallet observatory exposes no write routes", async () => {
  const post = await fetch(`${baseUrl}/api/founder/wallets`, { method: "POST", headers: { ...headers(), "Content-Type": "application/json" }, body: JSON.stringify({ availableBalanceCents: 1 }) });
  const put = await fetch(`${baseUrl}/api/founder/wallets/123`, { method: "PUT", headers: { ...headers(), "Content-Type": "application/json" }, body: JSON.stringify({ availableBalanceCents: 1 }) });
  const del = await fetch(`${baseUrl}/api/founder/wallets/123`, { method: "DELETE", headers: headers() });
  assert.equal(post.status, 404);
  assert.equal(put.status, 404);
  assert.equal(del.status, 404);
});