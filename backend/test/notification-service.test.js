"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createNotification,
  publishTemplate
} = require("../src/services/notificationService");
const { templates } = require("../src/services/notificationTemplates");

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

test("renders all work approval notifications with supplied currency, balance, and time greeting", async () => {
  const persisted = [];
  const Notification = {
    async create(input) {
      persisted.push(input);
      return { _id: "notification-3", ...input };
    }
  };
  const PushOutbox = {
    async create() {}
  };

  const cases = [
    {
      template: "transcription_approved",
      type: "transcription_update",
      title: "Transcription Job Approved 🎉",
      jobDescription: 'Your transcription "Weekly podcast interview" was approved.'
    },
    {
      template: "academic_approved",
      type: "academic_update",
      title: "Academic Writing Job Approved 🎉",
      jobDescription: "Your academic writing job has been successfully reviewed and approved."
    },
    {
      template: "notes_approved",
      type: "notes_update",
      title: "Note-Taking Job Approved 🎉",
      jobDescription: "Your note-taking job has been successfully reviewed and approved."
    }
  ];

  for (const [index, item] of cases.entries()) {
    await publishTemplate({
      template: item.template,
      values: {
        job_id: `task-${index + 1}`,
        job_title: "Weekly podcast interview",
        amount: "3.00",
        wallet_balance: "23.00",
        currency: "USD"
      },
      recipientId: `user-${index + 1}`,
      type: item.type,
      session: null,
      notificationModel: Notification,
      pushOutboxModel: PushOutbox
    });

    const notification = persisted[index];
    assert.equal(notification.title, item.title);
    assert.ok(notification.body.includes(item.jobDescription));
    if (item.template === "transcription_approved") {
      assert.ok(notification.body.includes("USD 3.00 was credited to your wallet."));
      assert.ok(notification.body.includes("New wallet balance: USD 23.00."));
    } else {
      assert.ok(notification.body.includes("USD 3.00 has been credited to your wallet."));
      assert.ok(notification.body.includes("Your current wallet balance is USD 23.00."));
    }
    assert.match(notification.body, /(?:Thank you, and )?have a great (morning|afternoon|evening)!$/i);
    assert.doesNotMatch(notification.body, /KSh/);
    if (item.template === "transcription_approved") {
      assert.equal(notification.pushBody, notification.body);
      assert.match(notification.pushBody, /Thank you, and have a great (morning|afternoon|evening)!$/);
    }
  }
});

test("work approval template updates leave rejection notifications unchanged", () => {
  assert.equal(
    templates.transcription_rejected.body,
    "Your transcription job #{job_id} was rejected. Reason: {reason}. You have one hour to resubmit."
  );
  assert.equal(
    templates.notes_rejected.body,
    "Your notes were rejected. Reason: {reason}. You have one hour to submit corrections."
  );
  assert.equal(
    templates.academic_rejected.body,
    "Your submission was rejected. Reason: {reason}. You have ONE HOUR to correct and resubmit. Deadline: {resubmission_deadline}."
  );
});