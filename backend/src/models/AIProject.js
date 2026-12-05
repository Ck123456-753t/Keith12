const mongoose = require("mongoose");
const schema = new mongoose.Schema({
  accountId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  instructions: { type: String, default: "", maxlength: 10000 },
  context: { type: String, default: "", maxlength: 20000 },
  lastActivityAt: { type: Date, default: Date.now }
}, { timestamps: true });
schema.index({ accountId: 1, updatedAt: -1 });
module.exports = mongoose.models.AIProject || mongoose.model("AIProject", schema);