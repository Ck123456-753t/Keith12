"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const mongoose = require("mongoose");

const userA = new mongoose.Types.ObjectId();
const userB = new mongoose.Types.ObjectId();
const notificationId = new mongoose.Types.ObjectId();
const records = [
  {
    _id: notificationId,
    recipientId: userA,
    type: "account_retention",
    title: "Retention notice",
    body: "Your account has a retention update.",
    category: "account",
    url: "/dashboard/membership",
    readAt: null,
    createdAt: new Date()
  }
];
const updates = [];
const counts = [];

function matches(record, filter) {
  if (filter._id && String(record._id) !== String(filter._id)) return false;
  if (filter.recipientId && String(record.recipientId) !== String(filter.recipientId)) return false;
  if (filter.readAt === null && record.readAt !== null) return false;
  if (filter.$or?.some(item => item.type === "chat_message")) {
    return record.type !== "chat_message" && record.readAt === null;
  }
  return true;
}

const Notification = {
  find(filter) {
    return {
      sort() { return this; },
      limit() { return this; },
      lean: async () => records.filter(item => matches(item, filter))
    };
  },
  async countDocuments(filter) {
    counts.push(filter);
    return records.filter(item => matches(item, filter)).length;
  },
  findOne(filter) {
    return { lean: async () => records.find(item => matches(item, filter)) || null };
  },
  async updateOne(filter, update) {
    updates.push({ filter, update });
    const record = records.find(item => matches(item, filter));
    if (record) Object.assign(record, update.$set);
    return { modifiedCount: record ? 1 : 0 };
  },
  async updateMany(filter, update) {
    let modifiedCount = 0;
    for (const record of records.filter(item => matches(item, filter))) {
      Object.assign(record, update.$set);
      modifiedCount += 1;
    }
    return { modifiedCount };
  }
};

const originalCache = new Map();
function replaceModule(path, exports) {
  const resolved = require.resolve(path);
  originalCache.set(resolved, require.cache[resolved]);
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports };
}

replaceModule("../src/middleware/requireAuth", (req, res, next) => {
  const id = req.get("x-test-user");
  if (!id) return res.status(401).json({ success: false });
  req.user = { _id: id, role: "user" };
  return next();
});
replaceModule("../src/models/Notification", Notification);
replaceModule("../src/models/ChatConversation", { find: () => ({ select() { return this; }, lean: async () => [] }) });
replaceModule("../src/models/ChatMessage", { find: () => ({ select() { return this; }, lean: async () => [] }) });
replaceModule("../src/models/User", { find: () => ({ select() { return this; }, lean: async () => [] }) });
const routes = require("../src/routes/notifications");

const app = express();
app.use(express.json());
app.use("/api/notifications", routes);
const server = app.listen(0, "127.0.0.1");
const ready = new Promise(resolve => server.once("listening", resolve));

test("notification history, unread state, and read mutations are scoped to the authenticated owner", async t => {
  await ready;
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    for (const [resolved, cached] of originalCache) {
      if (cached) require.cache[resolved] = cached;
      else delete require.cache[resolved];
    }
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/notifications`;
  const owner = await fetch(baseUrl, { headers: { "x-test-user": String(userA) } }).then(response => response.json());
  const other = await fetch(baseUrl, { headers: { "x-test-user": String(userB) } }).then(response => response.json());
  assert.equal(owner.notifications.length, 1);
  assert.equal(owner.notifications[0].type, "account_retention");
  assert.equal(owner.unreadCount, 1);
  assert.equal(other.notifications.length, 0);
  assert.equal(other.unreadCount, 0);
  assert.ok(counts.every(filter => String(filter.recipientId) === String(userA) || String(filter.recipientId) === String(userB)));

  const forbidden = await fetch(`${baseUrl}/${notificationId}/read`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "x-test-user": String(userB) }
  });
  assert.equal(forbidden.status, 404);
  assert.equal(records[0].readAt, null);

  const marked = await fetch(`${baseUrl}/${notificationId}/read`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "x-test-user": String(userA) }
  });
  assert.equal(marked.status, 200);
  assert.ok(records[0].readAt instanceof Date);
  assert.equal(String(updates[0].filter.recipientId), String(userA));

  const unread = await fetch(`${baseUrl}?category=unread`, {
    headers: { "x-test-user": String(userA) }
  }).then(response => response.json());
  assert.equal(unread.notifications.length, 0);
  assert.equal(unread.unreadCount, 0);
});