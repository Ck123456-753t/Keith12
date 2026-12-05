const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  accountId: { type: mongoose.Schema.Types.ObjectId, unique: true, required: true, index: true },
  theme: { type: String, enum: ["daylight", "night", "system"], default: "system" },
  defaultModel: { type: String, default: "" }, defaultDivision: { type: String, default: "assistant" },
  chat: { type: mongoose.Schema.Types.Mixed, default: {} }, accessibility: { type: mongoose.Schema.Types.Mixed, default: {} }, notifications: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { timestamps: true });
module.exports = mongoose.models.AIPreferences || mongoose.model("AIPreferences", schema);