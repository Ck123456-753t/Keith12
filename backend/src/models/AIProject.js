const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  accountId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  description: { type: String, default: "", maxlength: 4000 },
  instructions: { type: String, default: "", maxlength: 10000 },
  context: { type: String, default: "", maxlength: 20000 },
  purpose: { type: String, default: "", maxlength: 4000 },
  objectives: { type: [String], default: [] },
  background: { type: String, default: "", maxlength: 10000 },
  outputPreferences: { type: String, default: "", maxlength: 4000 },
  preferredDivision: { type: String, default: "assistant", enum: ["assistant", "studio", "research", "learn", "work", "business", "code", "creative", "career", "files", "automations"] },
  preferredModel: { type: String, default: "" },
  archivedAt: { type: Date, default: null, index: true },
  lastActivityAt: { type: Date, default: Date.now }
}, { timestamps: true });
schema.index({ accountId: 1, updatedAt: -1 });
module.exports = mongoose.models.AIProject || mongoose.model("AIProject", schema);