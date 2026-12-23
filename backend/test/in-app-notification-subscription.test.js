"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const User = require("../src/models/User");
const {
  createInAppNotificationSubscription,
  backfillInAppNotificationSubscriptions
} = require("../src/services/inAppNotificationSubscriptionService");

test("new accounts of every supported role default to an enabled in-app subscription", () => {
  const roles = User.schema.path("role").enumValues;
  assert.deepEqual(roles, ["user", "admin", "founder", "notes_operator"]);
  for (const role of roles) {
    const user = new User({ role });
    assert.equal(user.inAppNotificationSubscription.enabled, true, role);
    assert.ok(user.inAppNotificationSubscription.subscribedAt instanceof Date, role);
  }
});

test("subscription factory creates a timestamped enabled in-app subscription", () => {
  const now = new Date("2026-12-23T00:00:00.000Z");
  const subscription = createInAppNotificationSubscription(now);
  assert.deepEqual(subscription, { enabled: true, subscribedAt: now });
});

test("existing-account backfill fills only missing legacy subscription data and is safe to rerun", async () => {
  const calls = [];
  const UserModel = {
    async updateMany(filter, update) {
      calls.push({ filter, update });
      return { acknowledged: true, matchedCount: calls.length === 1 ? 4 : 0, modifiedCount: calls.length === 1 ? 4 : 0 };
    }
  };
  const now = new Date("2026-12-23T00:00:00.000Z");
  const first = await backfillInAppNotificationSubscriptions({ User: UserModel, now });
  const second = await backfillInAppNotificationSubscriptions({ User: UserModel, now });
  assert.equal(first.modifiedCount, 4);
  assert.equal(second.modifiedCount, 0);
  assert.deepEqual(calls[0].filter, {
    $or: [
      { inAppNotificationSubscription: { $exists: false } },
      { inAppNotificationSubscription: null },
      { "inAppNotificationSubscription.enabled": { $exists: false } },
      {
        "inAppNotificationSubscription.enabled": true,
        "inAppNotificationSubscription.subscribedAt": null
      }
    ]
  });
  assert.deepEqual(calls[0].update.$set, {
    "inAppNotificationSubscription.enabled": true,
    "inAppNotificationSubscription.subscribedAt": now
  });
});

test("backfill rejects invalid dates and invalid model dependencies", async () => {
  await assert.rejects(
    backfillInAppNotificationSubscriptions({ User: {}, now: new Date() }),
    /User model with updateMany/
  );
  await assert.rejects(
    backfillInAppNotificationSubscriptions({ User: { updateMany() {} }, now: "invalid" }),
    /valid backfill date/
  );
});