"use strict";

const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  memberId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true, index: true },
  previousUplineId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, immutable: true },
  newUplineId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, immutable: true },
  changedByFounderId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  reason: { type: String, required: true, trim: true, maxlength: 1000, immutable: true }
}, { timestamps: true, versionKey: false });

schema.index({ memberId:  1, createdAt: -1 });

module.exports = mongoose.models.FounderReferralHistory || mongoose.model("FounderReferralHistory", schema);