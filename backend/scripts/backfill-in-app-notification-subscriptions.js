"use strict";

require("dotenv").config();

const mongoose = require("mongoose");
const User = require("../src/models/User");
const { backfillInAppNotificationSubscriptions } = require("../src/services/inAppNotificationSubscriptionService");

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required.");
  const apply = process.argv.includes("--apply");
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
  try {
    const filter = {
      $or: [
        { "inAppNotificationSubscription.enabled": { $ne: true } },
        { "inAppNotificationSubscription.subscribedAt": null }
      ]
    };
    const pending = await User.countDocuments(filter);
    console.log(`Database: ${mongoose.connection.name}`);
    console.log(`Accounts needing default in-app subscription: ${pending}`);
    if (!apply) {
      console.log("Dry run only. Re-run with --apply to persist the idempotent backfill.");
      return;
    }
    const result = await backfillInAppNotificationSubscriptions({ User });
    console.log(`Backfill complete. Matched ${result.matchedCount}; modified ${result.modifiedCount}.`);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch(error => {
  console.error("In-app notification subscription backfill failed:", error.message);
  process.exitCode = 1;
});