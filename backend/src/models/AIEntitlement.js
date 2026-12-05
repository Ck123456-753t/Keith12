const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  workspaceUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
  planId: { type: String, default: "free", enum: ["free", "personal", "professional", "business", "enterprise"] },
  status: { type: String, enum: ["active", "suspended", "cancelled"], default: "active", index: true },
  source: { type: String, enum: ["default", "admin", "verified_payment"], default: "default" },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  startsAt: { type: Date, default: Date.now },
  endsAt: { type: Date, default: null }
}, { timestamps: true });

module.exports = mongoose.models.AIEntitlement || mongoose.model("AIEntitlement", schema);