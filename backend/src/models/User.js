const mongoose = require("mongoose");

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

    emailVerified: {
      type: Boolean,
      default: false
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

    bulkEmailUnsubscribedAt: {
      type: Date,
      default: null
    },

    emailVerificationRequired: {
      type: Boolean,
      default: false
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
      warningLastError: { type: String, default: "", maxlength: 500 },
      finalStatus: { type: String, enum: ["pending", "sending", "sent", "failed", "cancelled"], default: "pending" },
      finalDeliveredAt: { type: Date, default: null },
      finalAttempts: { type: Number, default: 0, min: 0 },
      finalClaimedAt: { type: Date, default: null },
      finalLastError: { type: String, default: "", maxlength: 500 },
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


module.exports = mongoose.model("User", userSchema);
