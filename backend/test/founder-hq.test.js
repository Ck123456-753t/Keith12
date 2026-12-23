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
const UserSession = require("../src/models/UserSession");
const SecurityEvent = require("../src/models/SecurityEvent");
const Device = require("../src/models/Device");
const DeviceRegistration = require("../src/models/DeviceRegistration");
const DeviceTransferRequest = require("../src/models/DeviceTransferRequest");
const Notification = require("../src/models/Notification");
const PushOutbox = require("../src/models/PushOutbox");
const deviceAccess = require("../src/services/deviceAccessService");
const securityEventChain = require("../src/services/securityEventChainService");
const mongoose = require("mongoose");
const Membership = require("../src/models/Membership");
const PlatformAnnouncement = require("../src/models/PlatformAnnouncement");
const TranscriptionSettings = require("../src/models/TranscriptionSettings");
const transcriptionRotationWorker = require("../src/services/transcriptionJobRotationWorker");
const founderRoutes = require("../src/routes/founder");

const founderId = "507f1f77bcf86cd799439011";
const memberId = "507f1f77bcf86cd799439012";
const parentId = "507f1f77bcf86cd799439013";
const originals = {
  userFindById: User.findById,
  userFindOne: User.findOne,
  userFind: User.find,
  userCountDocuments: User.countDocuments,
  userUpdateOne: User.updateOne,
  userFindOneAndUpdate: User.findOneAndUpdate,
  minuteFindOne: MinuteWallet.findOne,
  minuteFindOneAndUpdate: MinuteWallet.findOneAndUpdate,
  minuteTxCreate: MinuteTransaction.create,
  auditCreate: FounderAudit.create,
  auditFind: FounderAudit.find,
  auditCountDocuments: FounderAudit.countDocuments,
  securityEventFind: SecurityEvent.find,
  announcementFindByIdAndUpdate: PlatformAnnouncement.findByIdAndUpdate,
  transcriptionSettingsFindOne: TranscriptionSettings.findOne,
  transcriptionSettingsFindOneAndUpdate: TranscriptionSettings.findOneAndUpdate,
  setRotationWorkerEnabled: transcriptionRotationWorker.setTranscriptionJobRotationWorkerEnabled,
  restoreRotationArchivedJobs: transcriptionRotationWorker.restoreRotationArchivedJobs,
  transferFind: DeviceTransferRequest.find,
  transferFindById: DeviceTransferRequest.findById,
  registrationFindById: DeviceRegistration.findById,
  registrationFindOne: DeviceRegistration.findOne,
  registrationUpdateOne: DeviceRegistration.updateOne,
  registrationSave: DeviceRegistration.prototype.save,
  deviceFindById: Device.findById,
  notificationCreate: Notification.create,
  pushOutboxCreate: PushOutbox.create,
  referralCreate: ReferralHistory.create,
  sessionFindOne: FounderSession.findOne,
  sessionFind: FounderSession.find,
  sessionUpdateOne: FounderSession.updateOne,
  userSessionUpdateMany: UserSession.updateMany,
  authorizeRequestDevice: deviceAccess.authorizeRequestDevice,
  recordSecurityEvent: securityEventChain.recordSecurityEvent,
  membershipMethods: Object.fromEntries(
    ["create", "insertMany", "updateOne", "updateMany", "findOneAndUpdate", "deleteOne", "deleteMany", "replaceOne"]
      .map(method => [method, Membership[method]])
  ),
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
let targetMember;
let walletUpdateCount;
let sessionActive;
let sessionHistory;
let membershipWriteCount;
let pendingTransfer;
let oldRegistration;
let proposedDevice;
let oldDevice;
let capturedSecurityEvents;
let capturedNotifications;
let auditRecordsForRead;
let securityEventsForRead;
let announcementRecord;
let announcementUpdateFilter;
let announcementUpdate;
let rotationWorkerEnabled;
let rotationWorkerCalls;
let rotationRestoredCount;
let subscriptionAccounts;
let subscriptionFilter;
let subscriptionUpdateCount;
let subscriptionAccountExists;
let subscriptionCount;
let subscriptionRows;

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
  return { select() { return this; }, lean() { return this; }, session() { return Promise.resolve(value); } };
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
  capturedSecurityEvents = [];
  capturedNotifications = [];
  auditRecordsForRead = [];
  securityEventsForRead = [];
  announcementRecord = {
    _id: "507f1f77bcf86cd799439020",
    title: "Service maintenance",
    status: "published"
  };
  announcementUpdateFilter = null;
  announcementUpdate = null;
  rotationWorkerEnabled = null;
  rotationWorkerCalls = [];
  rotationRestoredCount = 3;
  TranscriptionSettings.findOne = () => ({
    select() { return this; },
    lean: async () => rotationWorkerEnabled === null ? null : { rotationWorkerEnabled }
  });
  TranscriptionSettings.findOneAndUpdate = async (_filter, update) => {
    if (typeof update.$set?.rotationWorkerEnabled === "boolean") {
      rotationWorkerEnabled = update.$set.rotationWorkerEnabled;
    }
    return { rotationWorkerEnabled };
  };
  transcriptionRotationWorker.setTranscriptionJobRotationWorkerEnabled = async enabled => {
    rotationWorkerCalls.push(enabled);
    return { enabled };
  };
  transcriptionRotationWorker.restoreRotationArchivedJobs = async () => ({ restoredCount: rotationRestoredCount });
  PlatformAnnouncement.findByIdAndUpdate = async (id, update) => {
    announcementUpdateFilter = String(id);
    announcementUpdate = update;
    if (String(id) !== String(announcementRecord._id)) return null;
    Object.assign(announcementRecord, update.$set);
    return announcementRecord;
  };
  capturedReferrals = [];
  walletUpdateCount = 0;
  sessionActive = true;
  membershipWriteCount = 0;
  for (const method of Object.keys(originals.membershipMethods)) {
    Membership[method] = async () => {
      membershipWriteCount++;
      throw new Error(`Unexpected membership write via ${method}`);
    };
  }
  sessionHistory = [{ createdAt: new Date(), lastSeenAt: new Date(), expiresAt: null, revokedAt: null }];
  userLookup = new Map();
  pendingTransfer = null;
  oldRegistration = null;
  proposedDevice = null;
  oldDevice = null;
  targetMember = {
    _id: memberId, firstName: "Member", lastName: "Tester", username: "member_tester", email: "member@example.test", role: "user", status: "active", sessionVersion: 4, referredBy: null,
    inAppNotificationSubscription: { enabled: false, subscribedAt: null },
    save: async function save() { return this; }
  };
  subscriptionAccounts = [];
  subscriptionFilter = null;
  subscriptionUpdateCount = 0;
  subscriptionAccountExists = true;
  subscriptionCount = 0;
  subscriptionRows = [];
  userLookup.set(memberId, targetMember);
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
        selectedFields: "",
        select(fields) { this.selectedFields = fields; return this; },
        session: async () => userLookup.get(String(id)) || {
          _id: memberId,
          firstName: "Member",
          lastName: "Tester",
          username: "member_tester",
          status: "active"
        }
      };
    }
    founderProfile.role = role;
    return { select: async () => founderProfile };
  };
  User.findOne = filter => {
    const id = String(filter._id);
    if (id === memberId && !subscriptionAccountExists) return queryResult(null);
    const found = userLookup.get(id) || (id === memberId
      ? { _id: memberId, role: "user", referredBy: null }
      : id === parentId ? { _id: parentId, role: "user", referredBy: null } : null);
    return queryResult(filter.role && found?.role !== filter.role ? null : found);
  };
  User.find = filter => {
    subscriptionFilter = filter;
    return {
      select() { return this; }, sort() { return this; }, skip() { return this; }, limit() { return this; },
      lean: async () => subscriptionRows.length ? subscriptionRows : subscriptionAccounts
    };
  };
  User.countDocuments = async () => subscriptionCount || subscriptionAccounts.length;
  User.updateOne = async (filter, update) => {
    subscriptionUpdateCount++;
    if (String(filter._id) !== String(targetMember._id) || targetMember.inAppNotificationSubscription?.enabled === true) {
      return { matchedCount: 0, modifiedCount: 0 };
    }
    targetMember.inAppNotificationSubscription = {
      enabled: update.$set["inAppNotificationSubscription.enabled"],
      subscribedAt: update.$set["inAppNotificationSubscription.subscribedAt"]
    };
    return { matchedCount: 1, modifiedCount: 1 };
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
  const readQuery = rows => ({
    sort() { return this; }, skip() { return this; }, limit() { return this; }, populate() { return this; },
    lean: async () => rows
  });
  FounderAudit.find = () => readQuery(auditRecordsForRead);
  FounderAudit.countDocuments = async () => auditRecordsForRead.length;
  SecurityEvent.find = () => readQuery(securityEventsForRead);
  ReferralHistory.create = async records => { capturedReferrals.push(...records); return records; };
  FounderSession.findOne = () => ({ select: async () => sessionActive ? ({ _id: "507f1f77bcf86cd799439015", lastSeenAt: new Date() }) : null });
  FounderSession.find = () => ({
    sort() { return this; }, limit() { return this; }, select() { return this; },
    lean: async () => sessionHistory
  });
  FounderSession.updateOne = async filter => {
    if (filter.tokenId === "founder-session-test-id") sessionActive = false;
    return { matchedCount: 1, modifiedCount: 1 };
  };
  UserSession.updateMany = async () => ({ matchedCount: 1, modifiedCount: 1 });
  deviceAccess.authorizeRequestDevice = async () => ({ allowed: true });
  securityEventChain.recordSecurityEvent = async event => {
    capturedSecurityEvents.push(event);
    return { success: true };
  };
  DeviceTransferRequest.find = () => ({
    sort() { return this; }, limit() { return this; }, populate() { return this; },
    lean: async () => pendingTransfer ? [pendingTransfer] : []
  });
  DeviceTransferRequest.findById = () => ({ session: async () => pendingTransfer });
  DeviceRegistration.findById = () => ({ session: async () => oldRegistration });
  DeviceRegistration.findOne = () => ({ session: async () => oldRegistration?.status === "active" ? oldRegistration : null });
  DeviceRegistration.updateOne = async () => ({ modifiedCount: 1 });
  DeviceRegistration.prototype.save = async function save() { this._id = this._id || "507f1f77bcf86cd799439099"; return this; };
  Device.findById = id => ({
    select() { return this; },
    session: async () => String(id) === String(pendingTransfer?.oldDeviceId) ? oldDevice : proposedDevice
  });
  Notification.create = async records => {
    capturedNotifications.push(...records);
    return records.map(() => ({ _id: "507f1f77bcf86cd799439098" }));
  };
  PushOutbox.create = async () => [];
  mongoose.startSession = async () => ({
    withTransaction: async callback => callback(),
    endSession: async () => {}
  });
});

afterEach(() => {
  User.findById = originals.userFindById;
  User.findOne = originals.userFindOne;
  User.find = originals.userFind;
  User.countDocuments = originals.userCountDocuments;
  User.updateOne = originals.userUpdateOne;
  User.findOneAndUpdate = originals.userFindOneAndUpdate;
  MinuteWallet.findOne = originals.minuteFindOne;
  MinuteWallet.findOneAndUpdate = originals.minuteFindOneAndUpdate;
  MinuteTransaction.create = originals.minuteTxCreate;
  FounderAudit.create = originals.auditCreate;
  FounderAudit.find = originals.auditFind;
  FounderAudit.countDocuments = originals.auditCountDocuments;
  SecurityEvent.find = originals.securityEventFind;
  PlatformAnnouncement.findByIdAndUpdate = originals.announcementFindByIdAndUpdate;
  TranscriptionSettings.findOne = originals.transcriptionSettingsFindOne;
  TranscriptionSettings.findOneAndUpdate = originals.transcriptionSettingsFindOneAndUpdate;
  transcriptionRotationWorker.setTranscriptionJobRotationWorkerEnabled = originals.setRotationWorkerEnabled;
  transcriptionRotationWorker.restoreRotationArchivedJobs = originals.restoreRotationArchivedJobs;
  DeviceTransferRequest.find = originals.transferFind;
  DeviceTransferRequest.findById = originals.transferFindById;
  DeviceRegistration.findById = originals.registrationFindById;
  DeviceRegistration.findOne = originals.registrationFindOne;
  DeviceRegistration.updateOne = originals.registrationUpdateOne;
  DeviceRegistration.prototype.save = originals.registrationSave;
  Device.findById = originals.deviceFindById;
  Notification.create = originals.notificationCreate;
  PushOutbox.create = originals.pushOutboxCreate;
  ReferralHistory.create = originals.referralCreate;
  FounderSession.findOne = originals.sessionFindOne;
  FounderSession.find = originals.sessionFind;
  FounderSession.updateOne = originals.sessionUpdateOne;
  UserSession.updateMany = originals.userSessionUpdateMany;
  deviceAccess.authorizeRequestDevice = originals.authorizeRequestDevice;
  securityEventChain.recordSecurityEvent = originals.recordSecurityEvent;
  for (const [method, original] of Object.entries(originals.membershipMethods)) {
    Membership[method] = original;
  }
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

test("Founder subscription directory filters every account role and returns subscription state", async () => {
  subscriptionAccounts = [{
    _id: memberId, firstName: "Member", lastName: "Tester", username: "member_tester",
    email: "member@example.test", role: "user", status: "active",
    inAppNotificationSubscription: { enabled: false, subscribedAt: null }
  }];
  const { response, body } = await request("/notification-subscriptions?role=user&subscription=disabled&q=member");
  assert.equal(response.status, 200);
  assert.equal(body.pagination.total, 1);
  assert.equal(body.data[0].subscription.enabled, false);
  assert.equal(subscriptionFilter.$and[0].role, "user");
  assert.deepEqual(subscriptionFilter.$and[1].$and, [
    { "inAppNotificationSubscription.enabled": false },
    { "inAppNotificationSubscription.enabled": { $exists: true } }
  ]);
  assert.equal(subscriptionFilter.$and[2].$or[3].email instanceof RegExp, true);
  assert.equal(subscriptionFilter.$and[2].$or[3].email.test("member+tag@example.test"), true);

  await request("/notification-subscriptions?q=%5B");
  const literalBracket = subscriptionFilter.$and[0].$or[0].firstName;
  assert.equal(literalBracket.test("["), true);
  assert.equal(literalBracket.test("x"), false);

  await request("/notification-subscriptions?subscription=missing");
  assert.deepEqual(subscriptionFilter.$and[0].$or, [
    { inAppNotificationSubscription: null },
    { "inAppNotificationSubscription.enabled": { $exists: false } }
  ]);
});

test("Founder subscription directory paginates all schema-defined roles", async () => {
  const roles = User.schema.path("role").enumValues;
  subscriptionCount = 5;
  subscriptionRows = roles.map((role, index) => ({
    _id: `507f1f77bcf86cd79943901${index}`,
    firstName: `Account${index}`, lastName: "Test", username: `account_${index}`,
    email: `account_${index}@example.test`, role, status: "active",
    inAppNotificationSubscription: { enabled: index % 2 === 0, subscribedAt: null }
  }));
  const { response, body } = await request("/notification-subscriptions?page=2&limit=2");
  assert.equal(response.status, 200);
  assert.deepEqual(body.data.map(account => account.role), roles);
  assert.deepEqual(body.pagination, { page: 2, limit: 2, total: 5, pages: 3 });
});

test("Founder can enable a missing or disabled in-app subscription and audit it", async () => {
  targetMember.inAppNotificationSubscription = undefined;
  const { response, body } = await request(`/notification-subscriptions/${memberId}/enable`, { method: "PATCH", body: {} });
  assert.equal(response.status, 200);
  assert.equal(body.account.changed, true);
  assert.equal(body.account.subscription.enabled, true);
  assert.ok(body.account.subscription.subscribedAt);
  assert.equal(subscriptionUpdateCount, 1);
  assert.equal(capturedAudits.length, 1);
  assert.equal(capturedAudits[0].action, "account_notification_subscription.enable");
  assert.equal(String(capturedAudits[0].actorUserId), founderId);
  assert.equal(String(capturedAudits[0].targetUserId), memberId);
  assert.deepEqual(capturedAudits[0].before, { enabled: false });
  assert.equal(capturedAudits[0].after.enabled, true);
});

test("Founder subscription enable requires CSRF and safely handles invalid, missing, and already-enabled accounts", async () => {
  const noCsrf = await request(`/notification-subscriptions/${memberId}/enable`, { method: "PATCH", csrf: false, body: {} });
  assert.equal(noCsrf.response.status, 403);
  assert.equal(subscriptionUpdateCount, 0);

  const invalid = await request("/notification-subscriptions/not-an-id/enable", { method: "PATCH", body: {} });
  assert.equal(invalid.response.status, 400);
  assert.equal(subscriptionUpdateCount, 0);

  subscriptionAccountExists = false;
  const missing = await request(`/notification-subscriptions/${memberId}/enable`, { method: "PATCH", body: {} });
  assert.equal(missing.response.status, 404);

  subscriptionAccountExists = true;
  targetMember.inAppNotificationSubscription = { enabled: true, subscribedAt: new Date() };
  const enabled = await request(`/notification-subscriptions/${memberId}/enable`, { method: "PATCH", body: {} });
  assert.equal(enabled.response.status, 200);
  assert.equal(enabled.body.account.changed, false);
  assert.equal(subscriptionUpdateCount, 0);
  assert.equal(capturedAudits.length, 0);
});

test("Founder can archive an announcement and the action is audited", async () => {
  const { response, body } = await request(`/announcements/${announcementRecord._id}`, {
    method: "DELETE"
  });
  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.announcement.status, "archived");
  assert.equal(announcementUpdateFilter, announcementRecord._id);
  assert.equal(String(announcementUpdate.$set.updatedBy), founderId);
  assert.equal(capturedAudits.length, 1);
  assert.equal(capturedAudits[0].action, "announcement.archive");
  assert.equal(capturedAudits[0].reason, "Service maintenance");
});

test("announcement delete requires Founder CSRF and validates the announcement ID", async () => {
  const noCsrf = await request(`/announcements/${announcementRecord._id}`, {
    method: "DELETE", csrf: false
  });
  assert.equal(noCsrf.response.status, 403);

  const invalidId = await request("/announcements/not-an-id", { method: "DELETE" });
  assert.equal(invalidId.response.status, 400);
  assert.equal(announcementUpdateFilter, null);
  assert.equal(capturedAudits.length, 0);
});

test("announcement delete returns not found when the announcement does not exist", async () => {
  const { response, body } = await request("/announcements/507f1f77bcf86cd799439021", {
    method: "DELETE"
  });
  assert.equal(response.status, 404);
  assert.equal(body.success, false);
  assert.equal(capturedAudits.length, 0);
});

test("Founder can read and control transcription worker rotation with CSRF and audit", async () => {
  const initial = await request("/transcription/rotation-worker");
  assert.equal(initial.response.status, 200);
  assert.equal(initial.body.enabled, true);

  const invalid = await request("/transcription/rotation-worker", {
    method: "PUT", body: { enabled: "false" }
  });
  assert.equal(invalid.response.status, 400);

  const noCsrf = await request("/transcription/rotation-worker", {
    method: "PUT", body: { enabled: false }, csrf: false
  });
  assert.equal(noCsrf.response.status, 403);

  const activated = await request("/transcription/rotation-worker", {
    method: "PUT", body: { enabled: true }
  });
  assert.equal(activated.response.status, 200);
  assert.equal(activated.body.enabled, true);
  assert.deepEqual(rotationWorkerCalls, [true]);

  const deactivated = await request("/transcription/rotation-worker", {
    method: "PUT", body: { enabled: false }
  });
  assert.equal(deactivated.response.status, 200);
  assert.equal(deactivated.body.enabled, false);
  assert.equal(deactivated.body.restoredCount, rotationRestoredCount);
  assert.deepEqual(rotationWorkerCalls, [true, false]);
  assert.equal(capturedAudits.length, 2);
  assert.equal(capturedAudits[0].action, "transcription.rotation-worker.update");
  assert.equal(capturedAudits[0].after.enabled, true);
  assert.equal(capturedAudits[1].after.enabled, false);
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

function seedPendingTransfer() {
  pendingTransfer = {
    _id: "507f1f77bcf86cd799439020",
    userId: memberId,
    oldRegistrationId: "507f1f77bcf86cd799439021",
    oldDeviceId: "507f1f77bcf86cd799439022",
    proposedDeviceId: "507f1f77bcf86cd799439023",
    status: "pending",
    save: async function save() { return this; }
  };
  oldRegistration = {
    _id: pendingTransfer.oldRegistrationId,
    userId: memberId,
    deviceId: pendingTransfer.oldDeviceId,
    status: "active"
  };
  proposedDevice = { _id: pendingTransfer.proposedDeviceId, status: "active", deviceLabel: "Travel phone" };
  oldDevice = { _id: pendingTransfer.oldDeviceId, status: "active", deviceLabel: "Original laptop" };
}

test("Founder can approve a transfer without a reason and audit founder, time, account, and device details", async () => {
  seedPendingTransfer();
  const { response, body } = await request(`/device-transfers/${pendingTransfer._id}/approve`, {
    method: "POST", body: {}
  });

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.data.status, "approved");
  assert.equal(JSON.stringify(body).includes(pendingTransfer._id), false);
  assert.equal(pendingTransfer.status, "approved");
  assert.equal(String(pendingTransfer.reviewedByAdminId), founderId);
  assert.ok(pendingTransfer.reviewedAt instanceof Date);
  assert.equal(pendingTransfer.reviewReason, null);
  assert.equal(capturedAudits.length, 1);
  assert.equal(String(capturedAudits[0].actorUserId), founderId);
  assert.equal(String(capturedAudits[0].targetUserId), memberId);
  assert.equal(capturedAudits[0].action, "device-transfer.approve");
  assert.equal(capturedAudits[0].reason, "Founder approved a device transfer for @member_tester from Original laptop to Travel phone.");
  assert.equal(capturedAudits[0].metadata.transferRequestId, pendingTransfer._id);
  assert.equal(capturedAudits[0].metadata.oldDeviceId, pendingTransfer.oldDeviceId);
  assert.equal(capturedAudits[0].metadata.proposedDeviceId, pendingTransfer.proposedDeviceId);
  assert.equal(capturedAudits[0].metadata.accountLabel, "@member_tester");
  assert.equal(capturedAudits[0].metadata.oldDeviceLabel, "Original laptop");
  assert.equal(capturedAudits[0].metadata.proposedDeviceLabel, "Travel phone");
  assert.equal(capturedAudits[0].metadata.reviewedAt, pendingTransfer.reviewedAt.toISOString());
  assert.equal(capturedSecurityEvents[0].actorUserId, founderId);
  assert.match(capturedSecurityEvents[0].message, /approved.*device transfer/);
  assert.match(capturedSecurityEvents[0].message, /@member_tester/);
  assert.equal(/\b[a-f\d]{24}\b/i.test(capturedSecurityEvents[0].message), false);
  assert.equal(capturedNotifications[0].body, "A Founder approved the device transfer for @member_tester from Original laptop to Travel phone.");
  assert.equal(/\b[a-f\d]{24}\b/i.test(capturedNotifications[0].body), false);

  auditRecordsForRead = [{ ...capturedAudits[0], actorUserId: founderProfile, targetUserId: targetMember }];
  const auditRead = await request("/audit");
  assert.equal(auditRead.response.status, 200);
  assert.equal(auditRead.body.data[0].reason, capturedAudits[0].reason);
  assert.equal(JSON.stringify(auditRead.body).includes(pendingTransfer._id), false);
  assert.equal(JSON.stringify(auditRead.body).includes(pendingTransfer.oldDeviceId), false);
  assert.equal(JSON.stringify(auditRead.body).includes(pendingTransfer.proposedDeviceId), false);
});

test("Founder can reject a transfer without a reason and preserves the original registration", async () => {
  seedPendingTransfer();
  const originalStatus = oldRegistration.status;
  const { response, body } = await request(`/device-transfers/${pendingTransfer._id}/reject`, {
    method: "POST", body: {}
  });

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.data.status, "rejected");
  assert.equal(JSON.stringify(body).includes(pendingTransfer._id), false);
  assert.equal(pendingTransfer.status, "rejected");
  assert.equal(String(pendingTransfer.reviewedByAdminId), founderId);
  assert.ok(pendingTransfer.reviewedAt instanceof Date);
  assert.equal(pendingTransfer.reviewReason, null);
  assert.equal(oldRegistration.status, originalStatus);
  assert.equal(capturedAudits[0].action, "device-transfer.reject");
  assert.equal(capturedAudits[0].reason, "Founder rejected a device transfer for @member_tester from Original laptop to Travel phone.");
  assert.equal(capturedAudits[0].metadata.proposedDeviceId, pendingTransfer.proposedDeviceId);
  assert.equal(capturedSecurityEvents[0].eventType, "device_transfer_rejected");
  assert.match(capturedSecurityEvents[0].message, /@member_tester/);
  assert.equal(/\b[a-f\d]{24}\b/i.test(capturedSecurityEvents[0].message), false);
  assert.equal(capturedNotifications[0].body, "A Founder rejected the device transfer request for @member_tester from Original laptop to Travel phone. Your existing device registration was not replaced.");
  assert.equal(/\b[a-f\d]{24}\b/i.test(capturedNotifications[0].body), false);

  auditRecordsForRead = [{ ...capturedAudits[0], actorUserId: founderProfile, targetUserId: targetMember }];
  const auditRead = await request("/audit");
  assert.equal(auditRead.response.status, 200);
  assert.equal(/\b[a-f\d]{24}\b/i.test(JSON.stringify(auditRead.body)), false);
});

test("Founder device-transfer mutations still require CSRF protection", async () => {
  seedPendingTransfer();
  const { response } = await request(`/device-transfers/${pendingTransfer._id}/approve`, {
    method: "POST", body: {}, csrf: false
  });
  assert.equal(response.status, 403);
  assert.equal(pendingTransfer.status, "pending");
  assert.equal(capturedAudits.length, 0);
});

test("Founder can suspend and reactivate account access without changing membership", async () => {
  const suspended = await request(`/users/${memberId}/status`, {
    method: "PATCH", body: { status: "suspended", reason: "Confirmed policy violation" }
  });
  assert.equal(suspended.response.status, 200);
  assert.equal(suspended.body.member.status, "suspended");
  assert.equal(suspended.body.member.sessionVersion, 5);
  assert.equal(capturedAudits.length, 1);
  assert.equal(String(capturedAudits[0].actorUserId), founderId);
  assert.equal(String(capturedAudits[0].targetUserId), memberId);
  assert.equal(capturedAudits[0].action, "member.suspend");
  assert.equal(capturedAudits[0].reason, "Confirmed policy violation");
  assert.deepEqual(capturedAudits[0].before, { status: "active", sessionVersion: 4 });
  assert.deepEqual(capturedAudits[0].after, { status: "suspended", sessionVersion: 5 });

  const activated = await request(`/users/${memberId}/status`, {
    method: "PATCH", body: { status: "active", reason: "Suspension reviewed and cleared" }
  });
  assert.equal(activated.response.status, 200);
  assert.equal(activated.body.member.status, "active");
  assert.equal(activated.body.member.sessionVersion, 6);
  assert.equal(capturedAudits.length, 2);
  assert.equal(capturedAudits[1].action, "member.activate");
  assert.deepEqual(capturedAudits[1].before, { status: "suspended", sessionVersion: 5 });
  assert.deepEqual(capturedAudits[1].after, { status: "active", sessionVersion: 6 });
  assert.equal(membershipWriteCount, 0, "account reactivation must not grant, renew, cancel, or alter membership");
});

test("Founder member status changes require CSRF, a reason, and an eligible member", async () => {
  const noCsrf = await request(`/users/${memberId}/status`, {
    method: "PATCH", csrf: false, body: { status: "suspended", reason: "Valid reason" }
  });
  assert.equal(noCsrf.response.status, 403);

  const shortReason = await request(`/users/${memberId}/status`, {
    method: "PATCH", body: { status: "suspended", reason: "no" }
  });
  assert.equal(shortReason.response.status, 400);

  const longReason = await request(`/users/${memberId}/status`, {
    method: "PATCH", body: { status: "suspended", reason: "x".repeat(501) }
  });
  assert.equal(longReason.response.status, 400);

  const invalidStatus = await request(`/users/${memberId}/status`, {
    method: "PATCH", body: { status: "inactive", reason: "Valid status change reason" }
  });
  assert.equal(invalidStatus.response.status, 400);

  userLookup.set(parentId, { _id: parentId, role: "founder", status: "active", sessionVersion: 0 });
  const protectedRole = await request(`/users/${parentId}/status`, {
    method: "PATCH", body: { status: "suspended", reason: "Attempt to target founder" }
  });
  assert.equal(protectedRole.response.status, 404);
  assert.equal(targetMember.status, "active");
  assert.equal(targetMember.sessionVersion, 4);
  assert.equal(capturedAudits.length, 0);
});

test("revoked Founder session is rejected server-side", async () => {
  sessionActive = false;
  const { response, body } = await request("/auth/session");
  assert.equal(response.status, 401);
  assert.match(body.message, /revoked/i);
});

test("security view returns persisted Founder session history", async () => {
  const { response, body } = await request("/security/sessions");
  assert.equal(response.status, 200);
  assert.equal(body.sessions.length, 1);
  assert.equal(body.sessions[0].expiresAt, null);
});

test("logout revokes the persisted Founder session before clearing cookies", async () => {
  const { response, body } = await request("/auth/logout", { method: "POST" });
  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  const afterLogout = await request("/auth/session");
  assert.equal(afterLogout.response.status, 401);
  assert.match(afterLogout.body.message, /revoked/i);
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

test("upline changes require CSRF and can clear an existing upline", async () => {
  userLookup.set(memberId, { _id: memberId, role: "user", referredBy: parentId });
  const noCsrf = await request(`/uplines/${memberId}`, {
    method: "POST", csrf: false, body: { uplineId: null, reason: "Remove outdated referral" }
  });
  assert.equal(noCsrf.response.status, 403);
  assert.equal(capturedReferrals.length, 0);

  const { response, body } = await request(`/uplines/${memberId}`, {
    method: "POST", body: { uplineId: null, reason: "Remove outdated referral" }
  });
  assert.equal(response.status, 200);
  assert.equal(body.relationship.previousUplineId, parentId);
  assert.equal(body.relationship.newUplineId, null);
  assert.equal(capturedReferrals.length, 1);
  assert.equal(String(capturedReferrals[0].previousUplineId), parentId);
  assert.equal(capturedReferrals[0].newUplineId, null);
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