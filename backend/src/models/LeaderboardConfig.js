"use strict";

const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: "leaderboard", immutable: true },
  enabled: { type: Boolean, required: true, default: false },
  published: { type: Boolean, required: true, default: false },
  updatedByFounderId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }
}, { timestamps: true, versionKey: false });

module.exports = mongoose.models.LeaderboardConfig || mongoose.model("LeaderboardConfig", schema);