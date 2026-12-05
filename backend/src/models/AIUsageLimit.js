const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  scope: { type: String, enum: ["account", "model", "provider", "division"], required: true },
  key: { type: String, required: true, trim: true, maxlength: 120 },
  monthlyRequests: { type: Number, default: 0, min: 0 },
  monthlyTokens: { type: Number, default: 0, min: 0 },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }
}, { timestamps: true });
schema.index({ scope: 1, key: 1 }, { unique: true });
module.exports = mongoose.models.AIUsageLimit || mongoose.model("AIUsageLimit", schema);