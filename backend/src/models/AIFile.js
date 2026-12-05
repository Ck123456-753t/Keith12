const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  accountId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  conversationId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  projectId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
  originalName: { type: String, required: true, maxlength: 255 }, storageKey: { type: String, required: true, unique: true },
  mimeType: { type: String, required: true }, size: { type: Number, required: true }, createdAt: { type: Date, default: Date.now }
}, { timestamps: false });
module.exports = mongoose.models.AIFile || mongoose.model("AIFile", schema);