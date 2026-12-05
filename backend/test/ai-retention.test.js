const test = require("node:test");
const assert = require("node:assert/strict");
const Conversation = require("../src/models/AIConversation");
const Message = require("../src/models/AIMessage");
const AIFile = require("../src/models/AIFile");
const { cleanupExpired, RETENTION_MS } = require("../src/services/aiRetention");

test("PrimeTask AI retention is exactly 72 hours", () => {
  assert.equal(RETENTION_MS, 72 * 60 * 60 * 1000);
});

test("cleanup deletes only expired and already-pending conversations, idempotently", async t => {
  const originals = {
    find: Conversation.find,
    findOneAndUpdate: Conversation.findOneAndUpdate,
    updateOne: Conversation.updateOne,
    deleteOne: Conversation.deleteOne,
    deleteMessages: Message.deleteMany,
    findFiles: AIFile.find,
    deleteFiles: AIFile.deleteMany
  };
  t.after(() => {
    Conversation.find = originals.find;
    Conversation.findOneAndUpdate = originals.findOneAndUpdate;
    Conversation.updateOne = originals.updateOne;
    Conversation.deleteOne = originals.deleteOne;
    Message.deleteMany = originals.deleteMessages;
    AIFile.find = originals.findFiles;
    AIFile.deleteMany = originals.deleteFiles;
  });

  const calls = { removed: [], messages: [], files: [] };
  Conversation.find = () => ({ select: () => ({ lean: async () => [{ _id: "expired" }, { _id: "pending" }] }) });
  Conversation.findOneAndUpdate = async ({ _id }) => _id === "expired" || _id === "pending" ? { _id } : null;
  AIFile.find = () => ({ select: () => ({ lean: async () => [] }) });
  AIFile.deleteMany = async query => { calls.files.push(query.conversationId); };
  Message.deleteMany = async query => { calls.messages.push(query.conversationId); };
  Conversation.updateOne = async ({ _id }, update) => { assert.equal(update.$set.deletionStatus, "deleted"); calls.removed.push(_id); };
  Conversation.deleteOne = async ({ _id }) => { calls.removed.push(_id); };

  const result = await cleanupExpired(new Date("2026-12-05T00:00:00.000Z"));
  assert.deepEqual(result, { scanned: 2, deleted: 2 });
  assert.deepEqual(calls.messages, ["expired", "pending"]);
  assert.deepEqual(calls.files, ["expired", "pending"]);
  assert.deepEqual(calls.removed, ["expired", "expired", "pending", "pending"]);
});

test("expiry query is based on UTC instant and excludes active future conversations", async t => {
  const original = Conversation.find;
  t.after(() => { Conversation.find = original; });
  let query;
  Conversation.find = value => { query = value; return { select: () => ({ lean: async () => [] }) }; };
  await cleanupExpired(new Date("2026-12-05T12:00:00.000Z"));
  assert.deepEqual(query, { $or: [{ deletionStatus: "pending" }, { deletionStatus: "active", expiresAt: { $lte: new Date("2026-12-05T12:00:00.000Z") } }] });
});