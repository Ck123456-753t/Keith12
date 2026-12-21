"use strict";

const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true, immutable: true },
  visible: { type: Boolean, default: true, required: true },
  featured: { type: Boolean, default: false, required: true },
  showWithdrawals: { type: Boolean, default: false, required: true },
  displayFirstName: { type: String, trim: true, maxlength: 60, default: null },
  displayLastName: { type: String, trim: true, maxlength: 60, default: null },
  manualRank: { type: Number, min: 1, max: 1000000, default: null }
}, { timestamps: true, versionKey: false });

module.exports = mongoose.models.LeaderboardMemberSetting || mongoose.model("LeaderboardMemberSetting", schema);