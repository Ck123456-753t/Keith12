const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  accountId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  workspaceUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  conversationId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  division: { type: String, enum: ["assistant", "studio", "research", "learn", "work", "business", "code", "creative", "career", "files", "automations"], default: "assistant", index: true },
  messageId: { type: mongoose.Schema.Types.ObjectId, default: null },
  requestId: { type: String, required: true },
  provider: String, credentialInstanceId: { type: String, default: null, index: true }, requestedModel: String, model: String, status: { type: String, enum: ["succeeded", "failed", "cancelled"], required: true },
  inputTokens: { type: Number, default: 0 }, outputTokens: { type: Number, default: 0 },
  estimatedCostUsd: { type: Number, default: null }, actualCostUsd: { type: Number, default: null },
  durationMs: { type: Number, default: 0 }, fallbackUsed: { type: Boolean, default: false },
  requestedAt: { type: Date, default: Date.now }
}, { timestamps: false });
schema.index({ accountId: 1, requestedAt: -1 });
schema.index({ accountId: 1, division: 1, requestedAt: -1 });
schema.index({ provider: 1, model: 1, requestedAt: -1 });
schema.index({ accountId: 1, requestId: 1 }, { unique: true });
module.exports = mongoose.models.AIUsage || mongoose.model("AIUsage", schema);