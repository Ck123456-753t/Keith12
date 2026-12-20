"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createNotification,
  publishTemplate
} = require("../src/services/notificationService");

test("repairs a missing outbox row when an idempotent notification retry finds the saved notification", async () => {
  const savedNotification = {
    _id: "notification-1",
    recipientId: "user-1",
    eventId: "event-1",
    dedupeKey: "event-1"
  };
  let notificationCreateCount = 0;
  let outboxCreateCount = 0;
  const repairs = [];

  const Notification = {
    async create() {
      notificationCreateCount += 1;
      if (notificationCreateCount === 1) return savedNotification;
      const error = new Error("Duplicate notification");
      error.code = 11000;
      throw error;
    },
    findOne() {
      return { lean: async () => savedNotification };
    }
  };

  const PushOutbox = {
    async create() {
      outboxCreateCount += 1;
      throw new Error("Temporary outbox write failure");
    },
    async updateOne(filter, update, options) {
      repairs.push({ filter, update, options });
    }
  };

  const input = {
    recipientId: "user-1",
    type: "account_update",
    title: "Account update",
    body: "Your account was updated.",
    eventId: "event-1",
    dedupeKey: "event-1",
    session: null,
    notificationModel: Notification,
    pushOutboxModel: PushOutbox
  };

  await assert.rejects(createNotification(input), /Temporary outbox write failure/);
  const retry = await createNotification(input);

  assert.equal(retry.duplicate, true);
  assert.equal(retry.notification._id, "notification-1");
  assert.equal(notificationCreateCount, 2);
  assert.equal(outboxCreateCount, 1);
  assert.equal(repairs.length, 1);
  assert.deepEqual(repairs[0].filter, { notificationId: "notification-1" });
  assert.equal(repairs[0].options.upsert, true);
});

test("writes notification and push outbox with the same transaction session", async () => {
  const session = { id: "transaction-session" };
  const calls = [];
  const Notification = {
    async create(records, options) {
      calls.push({ model: "notification", options });
      return [{ _id: "notification-2", ...records[0] }];
    }
  };
  const PushOutbox = {
    async create(records, options) {
      calls.push({ model: "outbox", options });
      return records;
    }
  };

  await createNotification({
    recipientId: "user-2",
    type: "account_update",
    title: "Account update",
    body: "Your account was updated.",
    session,
    notificationModel: Notification,
    pushOutboxModel: PushOutbox
  });

  assert.deepEqual(calls.map(call => call.model), ["notification", "outbox"]);
  assert.ok(calls.every(call => call.options.session === session));
});

test("renders work approval amounts using the supplied actual currency and balance", async () => {
  let persisted;
  const Notification = {
    async create(input) {
      persisted = input;
      return { _id: "notification-3", ...input };
    }
  };
  const PushOutbox = {
    async create() {}
  };

  await publishTemplate({
    template: "notes_approved",
    values: {
      job_id: "task-3",
      amount: "3.00",
      wallet_balance: "23.00",
      currency: "USD"
    },
    recipientId: "user-3",
    type: "notes_update",
    session: null,
    notificationModel: Notification,
    pushOutboxModel: PushOutbox
  });

  assert.match(persisted.body, /USD 3\.00/);
  assert.match(persisted.body, /USD 23\.00/);
  assert.doesNotMatch(persisted.body, /KSh/);
});