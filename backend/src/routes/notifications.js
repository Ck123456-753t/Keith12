"use strict";

const express = require("express");
const mongoose = require("mongoose");
const requireAuth = require("../middleware/requireAuth");
const Notification = require("../models/Notification");
const ChatConversation = require("../models/ChatConversation");
const ChatMessage = require("../models/ChatMessage");
const User = require("../models/User");

const router = express.Router();

router.get("/stream", requireAuth, async (req, res) => {
  res.status(200).set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no"
  });
  res.flushHeaders?.();
  res.write(`event: ready\ndata: {}\n\n`);
  const connectedAt = new Date();
  const seen = new Set();
  const heartbeat = setInterval(async () => {
    try {
      const fresh = await Notification.find({
        recipientId: req.user._id,
        createdAt: { $gte: connectedAt }
      }).sort({ createdAt: 1 }).limit(100).select("_id title category createdAt").lean();
      for (const item of fresh) {
        const id = String(item._id);
        if (seen.has(id)) continue;
        seen.add(id);
        res.write(`event: notification\ndata: ${JSON.stringify({ id, title: item.title, category: item.category, createdAt: item.createdAt })}\n\n`);
      }
      res.write(": keepalive\n\n");
    } catch (_) {
      // The stream is only a wake-up channel; clients still use authenticated
      // history polling, and a transient database issue must not kill delivery.
    }
  }, 5000);
  heartbeat.unref?.();
  req.on("close", () => {
    clearInterval(heartbeat);
  });
});

router.get("/", requireAuth, async (req, res) => {
  try {
    const requestedLimit = Number(req.query.limit);
    const limit = Number.isInteger(requestedLimit) ? Math.max(1, Math.min(requestedLimit, 100)) : 50;
    const filter = { recipientId: req.user._id };
    if (req.query.before && mongoose.isValidObjectId(req.query.before)) filter._id = { $lt: req.query.before };
    if (typeof req.query.category === "string" && req.query.category !== "all") {
      if (req.query.category === "unread") {
        filter.$or = [
          { type: "chat_message", messageReadAt: null },
          { type: { $ne: "chat_message" }, readAt: null }
        ];
      }
      else filter.category = req.query.category;
    }
    const [notifications, unreadCount, totalCount] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit).lean(),
      Notification.countDocuments({ recipientId: req.user._id, readAt: null, $or: [{ type: { $ne: "chat_message" } }, { messageReadAt: null }] }),
      Notification.countDocuments({ recipientId: req.user._id })
    ]);
    const chatNotifications = notifications.filter(item => item.type === "chat_message" && item.messageId && item.conversationId);
    const conversationIds = [...new Set(chatNotifications.map(item => String(item.conversationId)))];
    const privileged = ["admin", "founder"].includes(req.user.role);
    const conversations = conversationIds.length ? await ChatConversation.find({
      _id: { $in: conversationIds },
      $or: [{ participantIds: req.user._id }, ...(privileged ? [{ kind: "admin" }] : [])]
    }).select("_id kind").lean() : [];
    const conversationById = new Map(conversations.map(item => [String(item._id), item]));
    const authorized = chatNotifications.filter(item => conversationById.has(String(item.conversationId)));
    const messageIds = [...new Set(authorized.map(item => String(item.messageId)))];
    const messages = messageIds.length ? await ChatMessage.find({
      _id: { $in: messageIds },
      conversationId: { $in: conversations.map(item => item._id) }
    }).select("_id senderId text").lean() : [];
    const messageById = new Map(messages.map(item => [String(item._id), item]));
    const senderIds = [...new Set(messages.map(item => String(item.senderId)))];
    const senders = senderIds.length ? await User.find({ _id: { $in: senderIds } }).select("_id username role").lean() : [];
    const senderById = new Map(senders.map(item => [String(item._id), item]));

    return res.json({
      success: true,
      unreadCount,
      totalCount,
      nextCursor: notifications.length === limit ? String(notifications.at(-1)._id) : null,
      notifications: notifications.map(item => {
        const message = messageById.get(String(item.messageId));
        const conversation = conversationById.get(String(item.conversationId));
        if (item.type === "chat_message" && (!conversation || !message)) return null;
        const sender = message ? senderById.get(String(message.senderId)) : null;
        const senderLabel = conversation?.kind === "admin" && sender && ["admin", "founder"].includes(sender.role)
          ? "Admin" : (sender?.username ? `@${sender.username}` : "a member");
        return {
          id: String(item._id),
          type: item.type,
          title: item.title || (item.type === "chat_message" ? `New message from ${senderLabel}` : "PrimeTask Workspace"),
          body: item.body || (item.type === "chat_message" ? message?.text || "Open PRIMECHAT to view your new message." : "You have a new account notification."),
          category: item.category || (item.type === "chat_message" ? "messages" : "account"),
          url: item.url || "/dashboard/",
          conversationId: item.conversationId ? String(item.conversationId) : null,
          messageId: item.messageId ? String(item.messageId) : null,
          readAt: item.type === "chat_message" ? item.messageReadAt || null : item.readAt || null,
          createdAt: item.createdAt,
          priority: item.priority || "normal",
          metadata: item.metadata || {}
        };
      }).filter(Boolean)
    });
  } catch (error) {
    console.error("Notification list error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to load notifications." });
  }
});

router.patch("/messages/read", requireAuth, async (req, res) => {
  const conversationId = req.body?.conversationId;
  if (!mongoose.isValidObjectId(conversationId)) return res.status(400).json({ success: false, message: "Invalid conversation ID." });
  try {
    const privileged = ["admin", "founder"].includes(req.user.role);
    const conversation = await ChatConversation.findOne({
      _id: conversationId,
      active: true,
      $or: [
        { participantIds: req.user._id },
        ...(privileged ? [{ kind: "admin" }] : [])
      ]
    }).select("_id").lean();
    if (!conversation) return res.status(404).json({ success: false, message: "Conversation not found." });
    const ids = await ChatMessage.find({ conversationId, senderId: { $ne: req.user._id } }).distinct("_id");
    const result = ids.length ? await Notification.updateMany({ recipientId: req.user._id, conversationId, messageId: { $in: ids }, messageReadAt: null }, { $set: { messageReadAt: new Date() } }) : { modifiedCount: 0 };
    return res.json({ success: true, modifiedCount: result.modifiedCount || 0 });
  } catch (error) {
    console.error("Chat notification read sync error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to synchronize message read status." });
  }
});

router.patch("/read-all", requireAuth, async (req, res) => {
  try {
    const result = await Notification.updateMany({ recipientId: req.user._id, readAt: null, type: { $ne: "chat_message" } }, { $set: { readAt: new Date() } });
    return res.json({ success: true, modifiedCount: result.modifiedCount });
  } catch (error) {
    console.error("Mark all notifications read error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to update notifications." });
  }
});

router.patch("/:id/read", requireAuth, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid notification ID." });
  try {
    const notification = await Notification.findOne({ _id: req.params.id, recipientId: req.user._id }).lean();
    if (!notification) return res.status(404).json({ success: false, message: "Notification not found." });
    const now = new Date();
    if (notification.type === "chat_message") {
      const privileged = ["admin", "founder"].includes(req.user.role);
      const conversation = await ChatConversation.findOne({
        _id: notification.conversationId,
        active: true,
        $or: [
          { participantIds: req.user._id },
          ...(privileged ? [{ kind: "admin" }] : [])
        ]
      }).select("_id").lean();
      const message = conversation ? await ChatMessage.findOne({ _id: notification.messageId, conversationId: conversation._id, senderId: { $ne: req.user._id } }).select("_id").lean() : null;
      if (!message) return res.status(404).json({ success: false, message: "Notification not found." });
      await Notification.updateOne({ _id: notification._id, recipientId: req.user._id }, { $set: { messageReadAt: now } });
    } else {
      await Notification.updateOne({ _id: notification._id, recipientId: req.user._id }, { $set: { readAt: now } });
    }
    return res.json({ success: true, notification: { id: String(notification._id), readAt: now } });
  } catch (error) {
    console.error("Mark notification read error:", error.message);
    return res.status(500).json({ success: false, message: "Unable to update notifications." });
  }
});

module.exports = router;