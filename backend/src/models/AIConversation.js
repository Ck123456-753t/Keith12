const mongoose = require("mongoose");
const conversationSchema = new mongoose.Schema({
  accountId: { type: mongoose.Schema.Types.ObjectId, ref: "AIAccount", required: true, index: true },
  title: { type: String, trim: true, maxlength: 160, default: "New conversation" },
  division: { type: String, enum: ["assistant", "studio", "research", "learn", "work", "business", "code", "creative", "career", "files", "automations"], default: "assistant" },
  projectId: { type: mongoose.Schema.Types.ObjectId, ref: "AIProject", default: null, index: true },
  model: { type: String, default: null },
  saved: { type: Boolean, default: false, index: true },
  lastActivityAt: { type: Date, default: Date.now, index: true },
  expiresAt: { type: Date, default: () => new Date(Date.now() + 72 * 60 * 60 * 1000), index: true },
  deletionStatus: { type: String, enum: ["active", "pending", "deleted"], default: "active", index: true },
  moderationStatus: { type: String, enum: ["unreviewed", "flagged", "cleared"], default: "unreviewed", index: true },
  moderationReason: { type: String, trim: true, maxlength: 500, default: null },
  moderationUpdatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  moderationUpdatedAt: { type: Date, default: null }
}, { timestamps: true });
conversationSchema.index({ accountId: 1, lastActivityAt: -1 });
conversationSchema.index({ deletionStatus: 1, expiresAt: 1 });
conversationSchema.index({ moderationStatus: 1, lastActivityAt: -1 });
module.exports = mongoose.models.AIConversation || mongoose.model("AIConversation", conversationSchema);