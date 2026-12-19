"use strict";

const express = require("express");
const mongoose = require("mongoose");
const requireAuth = require("../middleware/requireAuth");
const Notification = require("../models/Notification");
const ChatConversation = require("../models/ChatConversation");
const ChatMessage = require("../models/ChatMessage");
const User = require("../models/User");

const router = express.Router();

router.get("/", requireAuth, async (req, res) => {
  try {
    const requestedLimit = Number(req.query.limit);
    const limit = Number.isInteger(requestedLimit)
      ? Math.max(1, Math.min(requestedLimit, 100))
      : 50;

    const [notifications, unreadCount] = await Promise.all([
      Notification.find({
        recipientId: req.user._id
      })
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),

      Notification.countDocuments({
        recipientId: req.user._id,
        readAt: null
      })
    ]);

    const chatNotifications = notifications.filter((item) =>
      item.type === "chat_message" && item.messageId && item.conversationId
    );
    const conversationIds = [...new Set(chatNotifications.map((item) =>
      String(item.conversationId)
    ))];
    const privilegedUser = ["admin", "founder"].includes(req.user.role);
    const conversations = conversationIds.length
      ? await ChatConversation.find({
        _id: { $in: conversationIds },
        $or: [
          { participantIds: req.user._id },
          ...(privilegedUser ? [{ kind: "admin" }] : [])
        ]
      }).select("_id kind").lean()
      : [];
    const conversationById = new Map(conversations.map((conversation) => [
      String(conversation._id), conversation
    ]));
    const authorizedConversationIds = conversations.map((conversation) => conversation._id);
    const authorizedChatNotifications = chatNotifications.filter((item) =>
      conversationById.has(String(item.conversationId))
    );
    const messageIds = [...new Set(authorizedChatNotifications.map((item) =>
      String(item.messageId)
    ))];
    const messages = messageIds.length
      ? await ChatMessage.find({
        _id: { $in: messageIds },
        conversationId: { $in: authorizedConversationIds }
      }).select("_id senderId text").lean()
      : [];
    const messageById = new Map(messages.map((message) => [
      String(message._id), message
    ]));
    const senderIds = [...new Set(messages
      .filter((message) => message.senderId)
      .map((message) => String(message.senderId)))];
    const senders = senderIds.length
      ? await User.find({ _id: { $in: senderIds } }).select("_id username role").lean()
      : [];
    const senderById = new Map(senders.map((sender) => [
      String(sender._id), sender
    ]));

    return res.json({
      success: true,
      unreadCount,
      notifications: notifications.map((item) => {
        const message = messageById.get(String(item.messageId));
        const conversation = conversationById.get(String(item.conversationId));
        const sender = message?.senderId
          ? senderById.get(String(message.senderId))
          : null;
        const senderLabel = conversation?.kind === "admin" && sender &&
          ["admin", "founder"].includes(sender.role)
          ? "Admin"
          : sender?.username
            ? `@${sender.username}`
            : "a member";
        const isChatMessage = item.type === "chat_message";

        return {
          id: String(item._id),
          type: item.type,
          title: item.title || (isChatMessage
            ? `New message from ${senderLabel}`
            : "PrimeTask Workspace"),
          body: item.body || (isChatMessage
            ? message?.text || "Open PRIMECHAT to view your new message."
            : "You have a new account notification."),
          category: item.category || (isChatMessage ? "messages" : "account"),
          url: item.url || "/dashboard/",
          conversationId: item.conversationId
            ? String(item.conversationId)
            : null,
          messageId: item.messageId ? String(item.messageId) : null,
          readAt: item.readAt || null,
          createdAt: item.createdAt
        };
      })
    });
  } catch (error) {
    console.error("Notification list error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to load notifications."
    });
  }
});

router.patch("/read-all", requireAuth, async (req, res) => {
  try {
    const result = await Notification.updateMany(
      { recipientId: req.user._id, readAt: null },
      { $set: { readAt: new Date() } }
    );

    return res.json({
      success: true,
      modifiedCount: result.modifiedCount
    });
  } catch (error) {
    console.error("Mark all notifications read error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to update notifications."
    });
  }
});

router.patch("/:id/read", requireAuth, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid notification ID."
    });
  }

  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, recipientId: req.user._id },
      { $set: { readAt: new Date() } },
      { returnDocument: 'after' }
    ).lean();

    if (!notification) {
      return res.status(404).json({
        success: false,
        message: "Notification not found."
      });
    }

    return res.json({
      success: true,
      notification: {
        id: String(notification._id),
        readAt: notification.readAt
      }
    });
  } catch (error) {
    console.error("Mark notification read error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to update notification."
    });
  }
});

module.exports = router;
