"use strict";

const mongoose = require("mongoose");

const userSessionSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    immutable: true
  },
  tokenId: {
    type: String,
    required: true,
    unique: true,
    immutable: true,
    maxlength: 80
  },
  deviceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Device",
    required: true,
    immutable: true
  },
  createdAt: { type: Date, default: Date.now, immutable: true },
  lastSeenAt: { type: Date, default: Date.now },
  revokedAt: { type: Date, default: null },
  revokedReason: { type: String, default: "", maxlength: 200 },
  ipAddress: { type: String, default: null, maxlength: 100, immutable: true },
  userAgent: { type: String, default: null, maxlength: 1000, immutable: true }
}, { timestamps: true, versionKey: false });

userSessionSchema.index({ userId: 1, revokedAt: 1, createdAt: -1 });
userSessionSchema.index({ userId: 1, deviceId: 1, revokedAt: 1 });

module.exports = mongoose.models.UserSession || mongoose.model("UserSession", userSessionSchema);