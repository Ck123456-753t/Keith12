const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  key: { type: String, default: "primetask-ai", unique: true, immutable: true },
  configuration: { type: mongoose.Schema.Types.Mixed, required: true, default: {} },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }
}, { timestamps: true, versionKey: false });

module.exports = mongoose.models.AIProviderConfiguration || mongoose.model("AIProviderConfiguration", schema);