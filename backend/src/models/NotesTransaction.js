"use strict";

const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    immutable: true,
    index: true
  },
  walletId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "NotesWallet",
    required: true,
    immutable: true
  },
  type: {
    type: String,
    enum: [
      "credit_purchase",
      "task_reservation",
      "task_debit",
      "reservation_release",
      "refund",
      "task_earning",
      "admin_adjustment",
      "withdrawal",
      "withdrawal_reversal"
    ],
    required: true,
    immutable: true
  },
  status: { type: String, enum: ["completed"], default: undefined, immutable: true },
  currency: { type: String, enum: ["USD"], default: "USD", immutable: true },
  createdByFounderId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: undefined, immutable: true },
  idempotencyKey: { type: String, trim: true, minlength: 8, maxlength: 100, default: undefined, immutable: true },
  walletCategory: { type: String, enum: ["noteTaking"], default: undefined, immutable: true },
  adjustmentDirection: { type: String, enum: ["credit", "debit"], default: undefined, immutable: true },
  adjustmentBeforeCents: { type: Number, min: 0, validate: Number.isSafeInteger, default: undefined, immutable: true },
  adjustmentAfterCents: { type: Number, min: 0, validate: Number.isSafeInteger, default: undefined, immutable: true },
  adjustmentReason: { type: String, trim: true, maxlength: 500, default: undefined, immutable: true },
  amountCents: {
    type: Number,
    required: true,
    validate: {
      validator: Number.isSafeInteger,
      message: "Transaction amounts must be whole USD cents."
    },
    immutable: true
  },
  reference: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    maxlength: 180,
    immutable: true
  },
  description: {
    type: String,
    default: "",
    trim: true,
    maxlength: 500,
    immutable: true
  },
  metadata: {
    type: mongoose.Schema.Types.Mixed,
    default: undefined,
    immutable: true
  }
}, {
  timestamps: true,
  versionKey: false
});

schema.index({ userId: 1, createdAt: -1 });
schema.index(
  { createdByFounderId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { createdByFounderId: { $type: "objectId" }, idempotencyKey: { $type: "string" } }, name: "unique_founder_notes_adjustment_idempotency" }
);

module.exports = mongoose.models.NotesTransaction ||
  mongoose.model("NotesTransaction", schema);
