"use strict";

const crypto = require("node:crypto");
const Notification = require("../models/Notification");
const PushOutbox = require("../models/PushOutbox");
const { renderNotificationTemplate } = require("./notificationTemplates");

function safePath(value, fallback = "/dashboard/") {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return fallback;
  try {
    const parsed = new URL(value, "https://primetask.invalid");
    if (parsed.origin !== "https://primetask.invalid" || parsed.pathname.startsWith("/dashboard/admin")) return fallback;
    return parsed.pathname + parsed.search + parsed.hash;
  } catch { return fallback; }
}

async function createNotification({
  recipientId,
  type,
  title,
  body,
  category = "account",
  url = "/dashboard/",
  eventId,
  dedupeKey,
  priority = "normal",
  locale = "en",
  metadata = {},
  pushTitle,
  pushBody,
  conversationId,
  messageId,
  session,
  notificationModel = Notification,
  pushOutboxModel = PushOutbox
}) {
  if (!recipientId || !type || !title || !body) {
    throw new Error("Notification recipient, type, title, and body are required.");
  }
  if (session === undefined) {
    throw new Error("Notification creation requires an explicit MongoDB session (or null).");
  }

  const safeUrl = safePath(url);
  const safeMetadata = metadata && typeof metadata === "object" && !Array.isArray(metadata)
    ? metadata
    : {};
  const fallbackId = eventId || dedupeKey || crypto.randomUUID();
  const safePushBody = pushBody || (category === "payments" || category === "messages"
    ? "You have a new PrimeTask notification. Sign in to view it."
    : String(body).slice(0, 240));
  const safePushTitle = category === "payments" || category === "messages"
    ? "PrimeTask Workspace"
    : (pushTitle || title);
  const notificationInput = {
    recipientId,
    type,
    title: String(title).slice(0, 120),
    body: String(body).slice(0, 500),
    category: String(category).slice(0, 40),
    url: safeUrl,
    eventId: String(fallbackId).slice(0, 180),
    dedupeKey: dedupeKey ? String(dedupeKey).slice(0, 180) : undefined,
    priority,
    locale,
    metadata: safeMetadata,
    pushTitle: String(safePushTitle).slice(0, 120),
    pushBody: String(safePushBody).slice(0, 240),
    ...(conversationId ? { conversationId } : {}),
    ...(messageId ? { messageId } : {})
  };

  let notification;
  try {
    if (session) {
      [notification] = await notificationModel.create([notificationInput], { session });
      await pushOutboxModel.create([{ notificationId: notification._id, recipientId }], { session });
    } else {
      notification = await notificationModel.create(notificationInput);
      await pushOutboxModel.create({ notificationId: notification._id, recipientId });
    }
  } catch (error) {
    if (error.code === 11000 && (dedupeKey || eventId) && !session) {
      const existing = await notificationModel.findOne({
        recipientId,
        $or: [
          ...(eventId ? [{ eventId: String(eventId) }] : []),
          ...(dedupeKey ? [{ dedupeKey: String(dedupeKey) }] : [])
        ]
      }).lean();
      if (existing) {
        // A previous attempt may have persisted the notification but failed
        // before creating its push outbox row. Repair that gap on idempotent
        // retries instead of returning a durable notification with no push job.
        try {
          await pushOutboxModel.updateOne(
            { notificationId: existing._id },
            { $setOnInsert: { notificationId: existing._id, recipientId } },
            { upsert: true }
          );
        } catch (outboxError) {
          // Concurrent retries can race on the outbox's unique notificationId.
          // Accept that duplicate only if the winning row is now present.
          if (outboxError.code !== 11000) throw outboxError;
          const repaired = await pushOutboxModel.findOne({
            notificationId: existing._id
          }).lean();
          if (!repaired) throw outboxError;
        }
        return { notification: existing, duplicate: true };
      }
    }
    throw error;
  }

  // For transactional publishers the SSE route observes committed MongoDB
  // records, never an uncommitted event. This also works across API replicas.
  return { notification, duplicate: false };
}

async function publishTemplate({ template, values, ...options }) {
  const rendered = renderNotificationTemplate(template, values, options.locale);
  return createNotification({ ...rendered, ...options, title: rendered.title, body: rendered.body });
}

async function createAccountNotification(options) {
  const result = await createNotification({
    ...options,
    type: options.type || "account_update",
    eventId: options.eventId || options.dedupeKey,
    session: options.session === undefined ? null : options.session
  });
  return result.notification;
}

module.exports = {
  createAccountNotification,
  createNotification,
  publishTemplate,
  safePath
};