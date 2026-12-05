const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  workspaceUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  accountId: { type: mongoose.Schema.Types.ObjectId, ref: "AIAccount", required: true, index: true },
  action: { type: String, required: true, maxlength: 100 },
  resourceId: { type: String, maxlength: 120, default: null },
  outcome: { type: String, enum: ["success", "failure"], required: true },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { timestamps: true, versionKey: false });
schema.index({ accountId: 1, createdAt: -1 });
module.exports = mongoose.models.AIUserAudit || mongoose.model("AIUserAudit", schema);