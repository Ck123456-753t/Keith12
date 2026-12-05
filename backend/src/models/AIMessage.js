const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  accountId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  conversationId: { type: mongoose.Schema.Types.ObjectId, ref: "AIConversation", required: true, index: true },
  role: { type: String, enum: ["user", "assistant", "system"], required: true },
  content: { type: String, required: true, maxlength: 50000 },
  status: { type: String, enum: ["processing", "completed", "failed"], default: "completed" },
  provider: { type: String, default: null }, model: { type: String, default: null },
  requestId: { type: String, default: null, index: true },
  inputTokens: { type: Number, default: 0 }, outputTokens: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now }
}, { versionKey: false });
schema.index({ conversationId: 1, createdAt: 1, _id: 1 });
schema.index({ accountId: 1, conversationId: 1, requestId: 1, role: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: "string" } } });
module.exports = mongoose.models.AIMessage || mongoose.model("AIMessage", schema);