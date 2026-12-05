const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  accountId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  conversationId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  projectId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  originalName: { type: String, required: true, maxlength: 255 }, storageKey: { type: String, required: true, unique: true },
  mimeType: { type: String, required: true }, size: { type: Number, required: true },
  sha256: { type: String, default: "" }, extractedText: { type: String, default: "", maxlength: 1000000 },
  extractionStatus: { type: String, enum: ["pending", "supported", "unsupported", "failed"], default: "pending" },
  lifecycle: { type: String, enum: ["conversation", "project", "account"], default: "conversation", index: true },
  replacedBy: { type: mongoose.Schema.Types.ObjectId, ref: "AIFile", default: null },
  createdAt: { type: Date, default: Date.now }
}, { timestamps: false });
schema.index({ accountId: 1, projectId: 1, createdAt: -1 });
module.exports = mongoose.models.AIFile || mongoose.model("AIFile", schema);