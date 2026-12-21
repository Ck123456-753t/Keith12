"use strict";

const mongoose = require("mongoose");

const entrySchema = new mongoose.Schema({
  position: { type: Number, required: true },
  fullName: { type: String, required: true },
  profilePictureUrl: { type: String, default: null },
  wallets: { type: mongoose.Schema.Types.Mixed, default: {} },
  totalWithdrawals: { type: mongoose.Schema.Types.Mixed, default: null },
  totalPoints: { type: Number, required: true },
  featured: { type: Boolean, default: false }
}, { _id: false, strict: "throw" });

const schema = new mongoose.Schema({
  createdByFounderId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  reason: { type: String, trim: true, maxlength: 500, default: "Ranking snapshot", immutable: true },
  leaderboardEnabled: { type: Boolean, required: true, immutable: true },
  leaderboardPublished: { type: Boolean, required: true, immutable: true },
  entries: { type: [entrySchema], default: [], immutable: true },
  memberCount: { type: Number, required: true, min: 0, immutable: true }
}, { timestamps: true, versionKey: false });

schema.index({ createdAt: -1 });

module.exports = mongoose.models.LeaderboardSnapshot || mongoose.model("LeaderboardSnapshot", schema);