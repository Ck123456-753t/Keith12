const mongoose = require("mongoose");

const inAppNotificationSubscriptionSchema = new mongoose.Schema({
  enabled: { type: Boolean, default: true, required: true },
  subscribedAt: { type: Date, default: Date.now, required: true }
}, { _id: false });

const userSchema = new mongoose.Schema(
  {
    firstName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60
    },

    lastName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60
    },

    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      minlength: 3,
      maxlength: 30,
      match: /^[a-z0-9_]+$/
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254
    },

    phone: {
      type: String,
      required: true,
      trim: true,
      maxlength: 25
    },

    profilePictureUrl: {
      type: String,
      default: null,
      trim: true,
      maxlength: 2048
    },

    profilePicturePublicId: {
      type: String,
      default: null,
      select: false,
      maxlength: 255
    },

    selectedService: {
      type: String,
      enum: ["transcription", "note-taking", "data-entry", "academic-writing"],
      default: null
    },

    referredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null
    },

    passwordHash: {
      type: String,
      required: true,
      select: false
    },

    role: {
      type: String,
      enum: ["user", "admin", "founder", "notes_operator"],
      default: "user"
    },

    status: {
      type: String,
      enum: ["active", "inactive", "suspended"],
      default: "active"
    },

    marketingEmailOptIn: {
      type: Boolean,
      default: false,
      index: true
    },

    marketingEmailOptInAt: {
      type: Date,
      default: null
    },

    // In-app delivery is part of the account, not browser push permission.
    // The embedded record is created atomically with every Mongoose User insert.
    inAppNotificationSubscription: {
      type: inAppNotificationSubscriptionSchema,
      default: () => ({})
    },

    bulkEmailUnsubscribedAt: {
      type: Date,
      default: null
    },

    passwordResetTokenHash: {
      type: String,
      default: null,
      select: false
    },

    passwordResetExpiresAt: {
      type: Date,
      default: null,
      select: false
    },

    sessionVersion: {
      type: Number,
      default: 0,
      min: 0
    },

    lastLoginAt: {
      type: Date,
      default: null
    },

    retention: {
      eligible: { type: Boolean, default: true, index: true },
      scheduledDeletionAt: { type: Date, default: null, index: true },
      warningStatus: { type: String, enum: ["pending", "sending", "sent", "failed", "cancelled"], default: "pending" },
      warningDeliveredAt: { type: Date, default: null },
      warningAttempts: { type: Number, default: 0, min: 0 },
      warningClaimedAt: { type: Date, default: null },
      warningLastAttemptAt: { type: Date, default: null },
      warningNextRetryAt: { type: Date, default: null, index: true },
      warningResendMessageId: { type: String, default: null, maxlength: 255 },
      warningRetryable: { type: Boolean, default: true },
      warningReviewRequiredAt: { type: Date, default: null },
      warningLastError: { type: String, default: "", maxlength: 500 },
      warningNotificationStatus: { type: String, enum: ["pending", "sending", "sent", "failed", "cancelled"], default: "pending" },
      warningNotificationDeliveredAt: { type: Date, default: null },
      warningNotificationAttempts: { type: Number, default: 0, min: 0 },
      warningNotificationClaimedAt: { type: Date, default: null },
      warningNotificationLastError: { type: String, default: "", maxlength: 500 },
      finalStatus: { type: String, enum: ["pending", "sending", "sent", "failed", "cancelled"], default: "pending" },
      finalDeliveredAt: { type: Date, default: null },
      finalAttempts: { type: Number, default: 0, min: 0 },
      finalClaimedAt: { type: Date, default: null },
      finalLastAttemptAt: { type: Date, default: null },
      finalNextRetryAt: { type: Date, default: null, index: true },
      finalResendMessageId: { type: String, default: null, maxlength: 255 },
      finalRetryable: { type: Boolean, default: true },
      finalReviewRequiredAt: { type: Date, default: null },
      finalLastError: { type: String, default: "", maxlength: 500 },
      finalNotificationStatus: { type: String, enum: ["pending", "sending", "sent", "failed", "cancelled"], default: "pending" },
      finalNotificationDeliveredAt: { type: Date, default: null },
      finalNotificationAttempts: { type: Number, default: 0, min: 0 },
      finalNotificationClaimedAt: { type: Date, default: null },
      finalNotificationLastError: { type: String, default: "", maxlength: 500 },
      cancelledAt: { type: Date, default: null },
      cancellationReason: { type: String, default: "", maxlength: 120 },
      protectedAt: { type: Date, default: null },
      protectionReason: { type: String, default: "", maxlength: 120 },
      deletedAt: { type: Date, default: null },
      deletionOutcome: { type: String, default: "", maxlength: 120 }
    }
  },
  {
    timestamps: true,
    versionKey: false
  }
);

userSchema.index({
  status: 1,
  "retention.warningStatus": 1,
  "retention.warningNextRetryAt": 1
});
userSchema.index({
  status: 1,
  "retention.finalStatus": 1,
  "retention.finalNextRetryAt": 1
});


module.exports = mongoose.model("User", userSchema);
