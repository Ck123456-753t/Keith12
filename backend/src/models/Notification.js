"use strict";

const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema({
  recipientId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true
  },
    type: {
    type: String,
      enum: [
      "chat_message",
      "message_mention",
      "group_message",
      "work_update",
      "transcription_update",
      "notes_update",
      "wallet_topup",
      "withdrawal_requested",
      "withdrawal_approved",
      "withdrawal_processing",
      "withdrawal_paid",
      "withdrawal_rejected",
      "announcement",
      "task_available",
      "account_security",
      "device_transfer",
      "account_update",
      "chat_streak_unlocked",
      "chat_streak_reward",
      "deposit_completed",
      "deposit_rejected",
      "membership_activated",
      "commission_received",
      "admin_announcement",
      "account_retention"
      ],
      required: true
  },
  title: {
    type: String,
    trim: true,
    maxlength: 120,
    default: ""
  },
  body: {
    type: String,
    trim: true,
    maxlength: 500,
    default: ""
  },
  category: {
    type: String,
    trim: true,
    maxlength: 40,
    default: "account"
  },
  url: {
    type: String,
    trim: true,
    maxlength: 300,
    default: "/dashboard/"
  },
  dedupeKey: {
    type: String,
    trim: true,
    maxlength: 180,
    default: undefined
  },
  eventId: {
    type: String,
    trim: true,
    maxlength: 180,
    default: undefined
  },
  priority: {
    type: String,
    enum: ["low", "normal", "high", "critical"],
    default: "normal"
  },
  locale: {
    type: String,
    trim: true,
    maxlength: 20,
    default: "en"
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: () => ({})
  },
  pushTitle: {
    type: String,
    trim: true,
    maxlength: 120,
    default: "PrimeTask Workspace"
  },
  pushBody: {
    type: String,
    trim: true,
    maxlength: 240,
    default: "You have a new PrimeTask notification."
  },
  conversationId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "ChatConversation",
    default: null
  },
  messageId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "ChatMessage",
    default: null
  },
  messageReadAt: {
    type: Date,
    default: null
  },
  readAt: {
    type: Date,
    default: null
  }
}, {
  timestamps: true,
  versionKey: false
});

notificationSchema.index({ recipientId: 1, createdAt: -1 });
notificationSchema.index({ recipientId: 1, readAt: 1, createdAt: -1 });
notificationSchema.index(
  { recipientId: 1, dedupeKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dedupeKey: { $type: "string" } }
  }
);
notificationSchema.index(
  { recipientId: 1, eventId: 1 },
  {
    unique: true,
    partialFilterExpression: { eventId: { $type: "string" } }
  }
);

module.exports = mongoose.model("Notification", notificationSchema);
