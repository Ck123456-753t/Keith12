"use strict";

const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true, immutable: true },
  targetUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true, immutable: true },
  action: { type: String, required: true, trim: true, maxlength: 100, immutable: true },
  reason: { type: String, default: "", trim: true, maxlength: 1000, immutable: true },
  before: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
  after: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
  metadata: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
  ipAddress: { type: String, default: null, maxlength: 100, immutable: true },
  userAgent: { type: String, default: null, maxlength: 1000, immutable: true }
}, { timestamps: true, versionKey: false, strict: "throw" });

schema.index({ createdAt: -1 });
schema.index({ targetUserId: 1, createdAt: -1 });

module.exports = mongoose.models.FounderAuditLog || mongoose.model("FounderAuditLog", schema);