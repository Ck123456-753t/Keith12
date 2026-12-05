const Conversation = require("../models/AIConversation");
const Message = require("../models/AIMessage");
const File = require("../models/AIFile");
const fs = require("node:fs/promises");
const path = require("node:path");
const RETENTION_MS = 72 * 60 * 60 * 1000;

async function cleanupExpired(now = new Date()) {
  const expired = await Conversation.find({ $or: [{ deletionStatus: "pending" }, { deletionStatus: "active", expiresAt: { $lte: now } }] }).select("_id").lean();
  let deleted = 0;
  for (const item of expired) {
    const marked = await Conversation.findOneAndUpdate({ _id: item._id, $or: [{ deletionStatus: "pending" }, { deletionStatus: "active", expiresAt: { $lte: now } }] }, { $set: { deletionStatus: "pending" } }, { new: true });
    if (!marked) continue;
    const files = await File.find({ conversationId: marked._id }).select("_id storageKey").lean();
    for (const file of files) {
      try { await fs.unlink(path.join(process.env.AI_FILE_STORAGE_DIR || path.join(__dirname, "../../../private-ai-files"), path.basename(file.storageKey))); } catch (error) { if (error.code !== "ENOENT") throw error; }
    }
    await File.deleteMany({ conversationId: marked._id });
    await Message.deleteMany({ conversationId: marked._id });
    await Conversation.updateOne({ _id: marked._id, deletionStatus: "pending" }, { $set: { deletionStatus: "deleted" } });
    await Conversation.deleteOne({ _id: marked._id, deletionStatus: "deleted" });
    deleted++;
  }
  return { scanned: expired.length, deleted };
}

module.exports = { RETENTION_MS, cleanupExpired };