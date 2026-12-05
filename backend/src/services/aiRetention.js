const Conversation = require("../models/AIConversation");
const Message = require("../models/AIMessage");
const File = require("../models/AIFile");
const { storage } = require("./aiFileStorage");
const RETENTION_MS = 72 * 60 * 60 * 1000;

async function cleanupExpired(now = new Date()) {
  const expired = await Conversation.find({ $or: [{ deletionStatus: "pending" }, { deletionStatus: "active", expiresAt: { $lte: now } }] }).select("_id").lean();
  let deleted = 0;
  for (const item of expired) {
    const marked = await Conversation.findOneAndUpdate({ _id: item._id, $or: [{ deletionStatus: "pending" }, { deletionStatus: "active", expiresAt: { $lte: now } }] }, { $set: { deletionStatus: "pending" } }, { new: true });
    if (!marked) continue;
    const files = await File.find({ conversationId: marked._id }).select("_id storageKey projectId").lean();
    for (const file of files) {
      if (!file.projectId) try { await storage.delete(file.storageKey); } catch (error) { if (error.code !== "ENOENT") throw error; }
    }
    const projectFiles = files.filter(file => file.projectId);
    for (const file of projectFiles) await File.updateOne({ _id: file._id, conversationId: marked._id, projectId: file.projectId }, { $set: { conversationId: null, lifecycle: "project" } });
    await File.deleteMany({ conversationId: marked._id, projectId: null });
    await Message.deleteMany({ conversationId: marked._id });
    await Conversation.updateOne({ _id: marked._id, deletionStatus: "pending" }, { $set: { deletionStatus: "deleted" } });
    await Conversation.deleteOne({ _id: marked._id, deletionStatus: "deleted" });
    deleted++;
  }
  return { scanned: expired.length, deleted };
}

module.exports = { RETENTION_MS, cleanupExpired };