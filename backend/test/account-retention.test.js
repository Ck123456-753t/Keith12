"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createAccountRetentionService, DAY_MS } = require("../src/services/accountRetentionService");

const NOW = Date.UTC(2026, 0, 1, 12);
function fixture({ ageDays = 19, active = false, obligations = false, failEmail = false, failNotification = false } = {}) {
  const user = {
    _id: "test-user", role: "user", status: "active", firstName: "Test", lastName: "Member",
    email: "test@example.invalid", phone: "+10000000000", createdAt: new Date(NOW - ageDays * DAY_MS),
    retention: { eligible: true, warningStatus: "pending", finalStatus: "pending", warningAttempts: 0, finalAttempts: 0 }
  };
  const calls = { email: [], notifications: [], updates: [], membershipChecks: 0 };
  const User = {
    updateOne: async (filter, update) => {
      calls.updates.push({ filter, update });
      if (update.$set) for (const [path, value] of Object.entries(update.$set)) {
        const parts = path.split("."); let target = user;
        while (parts.length > 1) target = target[parts.shift()] ||= {};
        target[parts[0]] = value;
      }
      if (update.$inc?.sessionVersion) user.sessionVersion = (user.sessionVersion || 0) + update.$inc.sessionVersion;
      return { modifiedCount: 1 };
    },
    find: () => ({ sort() { return this; }, limit() { return this; }, lean: async () => user.status === "active" ? [user] : [] })
  };
  const existsResult = value => ({ then(resolve) { resolve(value); } });
  const Membership = { exists: async () => { calls.membershipChecks++; return active; } };
  const emptyQuery = { select() { return this; }, lean: async () => obligations ? { availableBalanceCents: 100 } : null };
  const service = createAccountRetentionService({
    User, Membership,
    Purchase: { exists: async () => obligations },
    Wallet: { findOne: () => emptyQuery },
    TranscriptionWallet: { findOne: () => emptyQuery },
    NotesWallet: { findOne: () => emptyQuery },
    MarketingWallet: { findOne: () => emptyQuery },
    DataEntryBidWallet: { findOne: () => emptyQuery },
    NotesPointsWallet: { findOne: () => emptyQuery },
    TranscriptionMinuteWallet: { findOne: () => emptyQuery },
    Withdrawal: { exists: async () => obligations },
    TranscriptionWithdrawal: { exists: async () => obligations },
    NotesWithdrawal: { exists: async () => obligations },
    DataEntryWithdrawal: { exists: async () => obligations },
    Deposit: { exists: async () => obligations },
    Commission: { exists: async () => obligations },
    sendEmail: async payload => {
      calls.email.push(payload.kind);
      if (failEmail) throw new Error("mail down");
      return { accepted: true, messageId: `retention-${payload.kind}` };
    },
    createNotification: async payload => {
      calls.notifications.push(payload);
      if (failNotification) throw new Error("outbox down");
      return { notification: { _id: `notification-${payload.eventId}` }, duplicate: false };
    },
    logger: { error() {} }
  });
  return { service, user, calls };
}

test("new account remains available and UTC age uses creation instant", async () => {
  const { service, calls } = fixture({ ageDays: 0 });
  assert.equal((await service.processRetention(new Date(NOW))).examined, 1);
  assert.deepEqual(calls.email, []);
});

test("Day 20 warning only sends without an active membership", async () => {
  const noMembership = fixture({ ageDays: 20 });
  await noMembership.service.processRetention(new Date(NOW));
  assert.deepEqual(noMembership.calls.email, ["warning"]);
  assert.equal(noMembership.calls.notifications.length, 1);
  assert.equal(noMembership.calls.notifications[0].title, "Important: Your Account Is Scheduled for Deletion.");
  assert.equal(noMembership.calls.notifications[0].recipientId, noMembership.user._id);
  assert.match(noMembership.calls.notifications[0].body, /45 days after registration/);
  assert.match(noMembership.calls.notifications[0].body, /unresolved financial obligations/);
  const member = fixture({ ageDays: 20, active: true });
  await member.service.processRetention(new Date(NOW));
  assert.deepEqual(member.calls.email, []);
  assert.equal(member.user.retention.eligible, false);
});

test("Day 45 final email precedes deletion and eligible account is anonymized", async () => {
  const { service, calls, user } = fixture({ ageDays: 45 });
  await service.processRetention(new Date(NOW));
  assert.deepEqual(calls.email, ["warning", "final"]);
  assert.deepEqual(calls.notifications.map(item => item.title), [
    "Important: Your Account Is Scheduled for Deletion.",
    "Final Account Retention Notice."
  ]);
  assert.equal(calls.notifications[1].recipientId, user._id);
  assert.match(calls.notifications[1].body, /has not yet been deactivated/);
  assert.equal(calls.notifications[1].eventId, `account-retention:${user._id}:final`);
  assert.equal(user.status, "inactive");
  assert.ok(user.retention.deletedAt);
  assert.equal(user.sessionVersion, 1);
});

test("active membership at Day 45 cancels final email and deletion", async () => {
  const { service, calls, user } = fixture({ ageDays: 45, active: true });
  await service.processRetention(new Date(NOW));
  assert.deepEqual(calls.email, []);
  assert.deepEqual(calls.notifications, []);
  assert.equal(user.status, "active");
  assert.equal(user.retention.eligible, false);
});

test("already-excluded retention accounts receive no retention email or notification", async () => {
  const item = fixture({ ageDays: 45 });
  item.user.retention.eligible = false;
  await item.service.processRetention(new Date(NOW));
  assert.deepEqual(item.calls.email, []);
  assert.deepEqual(item.calls.notifications, []);
  assert.equal(item.user.status, "active");
});

test("membership after warning cancels later final notification and deletion", async () => {
  const item = fixture({ ageDays: 20 });
  await item.service.processRetention(new Date(NOW));
  assert.deepEqual(item.calls.email, ["warning"]);
  const next = fixture({ ageDays: 45, active: true });
  next.user.retention.warningDeliveredAt = new Date(NOW - DAY_MS);
  await next.service.processRetention(new Date(NOW));
  assert.deepEqual(next.calls.email, []);
  assert.deepEqual(next.calls.notifications, []);
  assert.equal(next.user.status, "active");
});

test("financial obligations protect account and preserve all financial records", async () => {
  const { service, calls, user } = fixture({ ageDays: 45, obligations: true });
  await service.processRetention(new Date(NOW));
  assert.deepEqual(calls.email, ["warning"]);
  assert.deepEqual(calls.notifications.map(item => item.eventId), [`account-retention:${user._id}:warning`]);
  assert.equal(user.status, "active");
  assert.equal(calls.updates.some(call => call.update.$set?.["retention.deletionOutcome"]), false);
});

test("email delivery failure remains retryable and blocks the final milestone", async () => {
  const { service, calls, user } = fixture({ ageDays: 45, failEmail: true });
  await service.processRetention(new Date(NOW));
  assert.equal(user.status, "active");
  assert.equal(user.retention.warningStatus, "failed");
  assert.match(user.retention.warningLastError, /mail down/);
  assert.deepEqual(calls.email, ["warning"]);
  assert.equal(calls.notifications.some(item => item.eventId === `account-retention:${user._id}:final`), false);
});

test("repeated hourly runs create each retention notification once", async () => {
  const item = fixture({ ageDays: 20 });
  await item.service.processRetention(new Date(NOW));
  await item.service.processRetention(new Date(NOW + 60 * 60 * 1000));
  assert.deepEqual(item.calls.notifications.map(notification => notification.eventId), [
    `account-retention:${item.user._id}:warning`
  ]);
  assert.equal(item.user.retention.warningNotificationStatus, "sent");
});

test("email failure does not prevent outbox notification persistence", async () => {
  const item = fixture({ ageDays: 20, failEmail: true });
  await item.service.processRetention(new Date(NOW));
  assert.equal(item.user.retention.warningStatus, "failed");
  assert.equal(item.user.retention.warningNotificationStatus, "sent");
  assert.deepEqual(item.calls.notifications.map(notification => notification.recipientId), [item.user._id]);
});

test("outbox failure does not prevent warning email delivery and blocks the final milestone", async () => {
  const item = fixture({ ageDays: 45, failNotification: true });
  await item.service.processRetention(new Date(NOW));
  assert.deepEqual(item.calls.email, ["warning"]);
  assert.equal(item.user.retention.warningStatus, "sent");
  assert.equal(item.user.retention.warningNotificationStatus, "failed");
  assert.equal(item.user.retention.finalStatus, "pending");
  assert.equal(item.user.status, "active");
  assert.match(item.user.retention.warningNotificationLastError, /outbox down/);
});

test("financial obligations suppress the final email and in-app notification", async () => {
  const item = fixture({ ageDays: 45, obligations: true });
  await item.service.processRetention(new Date(NOW));
  assert.deepEqual(item.calls.email, ["warning"]);
  assert.deepEqual(item.calls.notifications.map(notification => notification.eventId), [
    `account-retention:${item.user._id}:warning`
  ]);
  assert.equal(item.user.status, "active");
});
