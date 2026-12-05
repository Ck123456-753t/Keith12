"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createAccountRetentionService, DAY_MS } = require("../src/services/accountRetentionService");

const NOW = Date.UTC(2026, 0, 1, 12);
function fixture({ ageDays = 19, active = false, obligations = false, failEmail = false } = {}) {
  const user = {
    _id: "test-user", role: "user", status: "active", firstName: "Test", lastName: "Member",
    email: "test@example.invalid", phone: "+10000000000", createdAt: new Date(NOW - ageDays * DAY_MS),
    retention: { eligible: true, warningStatus: "pending", finalStatus: "pending", warningAttempts: 0, finalAttempts: 0 }
  };
  const calls = { email: [], updates: [], membershipChecks: 0 };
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
    sendEmail: async payload => { calls.email.push(payload.kind); if (failEmail) throw new Error("mail down"); },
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
  const member = fixture({ ageDays: 20, active: true });
  await member.service.processRetention(new Date(NOW));
  assert.deepEqual(member.calls.email, []);
  assert.equal(member.user.retention.eligible, false);
});

test("Day 45 final email precedes deletion and eligible account is anonymized", async () => {
  const { service, calls, user } = fixture({ ageDays: 45 });
  await service.processRetention(new Date(NOW));
  assert.deepEqual(calls.email, ["warning", "final"]);
  assert.equal(user.status, "inactive");
  assert.ok(user.retention.deletedAt);
  assert.equal(user.sessionVersion, 1);
});

test("active membership at Day 45 cancels final email and deletion", async () => {
  const { service, calls, user } = fixture({ ageDays: 45, active: true });
  await service.processRetention(new Date(NOW));
  assert.deepEqual(calls.email, []);
  assert.equal(user.status, "active");
  assert.equal(user.retention.eligible, false);
});

test("membership after warning cancels later final notification and deletion", async () => {
  const item = fixture({ ageDays: 20 });
  await item.service.processRetention(new Date(NOW));
  assert.deepEqual(item.calls.email, ["warning"]);
  const next = fixture({ ageDays: 45, active: true });
  next.user.retention.warningDeliveredAt = new Date(NOW - DAY_MS);
  await next.service.processRetention(new Date(NOW));
  assert.deepEqual(next.calls.email, []);
  assert.equal(next.user.status, "active");
});

test("financial obligations protect account and preserve all financial records", async () => {
  const { service, calls, user } = fixture({ ageDays: 45, obligations: true });
  await service.processRetention(new Date(NOW));
  assert.deepEqual(calls.email, ["warning"]);
  assert.equal(user.status, "active");
  assert.equal(calls.updates.some(call => call.update.$set?.["retention.deletionOutcome"]), false);
});

test("email delivery failure remains retryable and never deletes", async () => {
  const { service, calls, user } = fixture({ ageDays: 45, failEmail: true });
  await service.processRetention(new Date(NOW));
  assert.equal(user.status, "active");
  assert.equal(user.retention.finalStatus, "failed");
  assert.match(user.retention.finalLastError, /mail down/);
  assert.equal(calls.email.includes("final"), true);
});
