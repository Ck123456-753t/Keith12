"use strict";

const DefaultUser = require("../models/User");

function createInAppNotificationSubscription(now = new Date()) {
  return { enabled: true, subscribedAt: new Date(now) };
}

async function backfillInAppNotificationSubscriptions({ User = DefaultUser, now = new Date() } = {}) {
  if (!User || typeof User.updateMany !== "function") {
    throw new TypeError("A User model with updateMany is required.");
  }
  const subscribedAt = new Date(now);
  if (Number.isNaN(subscribedAt.getTime())) throw new TypeError("A valid backfill date is required.");
  return User.updateMany(
    {
      $or: [
        { inAppNotificationSubscription: { $exists: false } },
        { inAppNotificationSubscription: null },
        { "inAppNotificationSubscription.enabled": { $exists: false } },
        {
          "inAppNotificationSubscription.enabled": true,
          "inAppNotificationSubscription.subscribedAt": null
        }
      ]
    },
    {
      $set: {
        "inAppNotificationSubscription.enabled": true,
        "inAppNotificationSubscription.subscribedAt": subscribedAt
      }
    }
  );
}

module.exports = {
  createInAppNotificationSubscription,
  backfillInAppNotificationSubscriptions
};