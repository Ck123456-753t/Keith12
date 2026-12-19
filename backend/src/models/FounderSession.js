"use strict";

const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  founderId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true, index: true },
  tokenId: { type: String, required: true, unique: true, immutable: true, maxlength: 80 },
  createdAt: { type: Date, default: Date.now, immutable: true },
  expiresAt: { type: Date, required: true, immutable: true },
  lastSeenAt: { type: Date, default: Date.now },
  revokedAt: { type: Date, default: null },
  revokedReason: { type: String, default: "", maxlength: 200 },
  ipAddress: { type: String, default: null, maxlength: 100, immutable: true },
  userAgent: { type: String, default: null, maxlength: 1000, immutable: true }
}, { timestamps: true, versionKey: false });

schema.index({ founderId: 1, createdAt: -1 });
schema.index({ founderId: 1, revokedAt: 1, expiresAt: 1 });

module.exports = mongoose.models.FounderSession || mongoose.model("FounderSession", schema);