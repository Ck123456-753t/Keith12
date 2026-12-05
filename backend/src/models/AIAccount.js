const mongoose = require("mongoose");

const aiAccountSchema = new mongoose.Schema({
  workspaceUserId: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true, index: true },
  status: { type: String, enum: ["active", "suspended", "closed"], default: "active", index: true },
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

module.exports = mongoose.models.AIAccount || mongoose.model("AIAccount", aiAccountSchema);