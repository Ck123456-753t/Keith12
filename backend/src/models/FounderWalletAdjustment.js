"use strict";

const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  founderId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  idempotencyKey: { type: String, required: true, minlength: 8, maxlength: 100, match: /^[A-Za-z0-9_-]+$/, immutable: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
  walletReference: { type: String, required: true, immutable: true },
  category: { type: String, enum: ["main", "transcription", "noteTaking"], required: true, immutable: true },
  direction: { type: String, enum: ["credit", "debit"], required: true, immutable: true },
  amountCents: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
  reason: { type: String, required: true, trim: true, maxlength: 500, immutable: true },
  previousBalanceCents: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
  newBalanceCents: { type: Number, required: true, min: 0, validate: Number.isSafeInteger }
}, { timestamps: true, versionKey: false });

schema.index({ founderId: 1, idempotencyKey: 1 }, { unique: true, name: "unique_founder_wallet_adjustment_request" });

module.exports = mongoose.models.FounderWalletAdjustment || mongoose.model("FounderWalletAdjustment", schema);