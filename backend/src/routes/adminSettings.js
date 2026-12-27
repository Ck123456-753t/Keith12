"use strict";

const express = require("express");
const requireAuth = require("../middleware/requireAuth");
const { requireFounder } = require("../middleware/portalAccess");
const PlatformSetting = require("../models/PlatformSetting");
const AdminAuditLog = require("../models/AdminAuditLog");

const router = express.Router();

router.use(requireAuth);
router.use((req, res, next) => {
  if (!["admin", "founder"].includes(req.user.role)) {
    return res.status(403).json({ success: false, message: "Administrator access is required." });
  }
  next();
});

function publicSettings(doc) {
  return {
    registrationEnabled: doc.registrationEnabled,
    maintenanceMode: doc.maintenanceMode,
    membershipUpgradesEnabled: doc.membershipUpgradesEnabled !== false,
    membershipUpgradePricingRule: doc.membershipUpgradePricingRule || "price_difference",
    membershipUpgradeRules: Array.isArray(doc.membershipUpgradeRules)
      ? doc.membershipUpgradeRules.map(rule => ({
          fromPlanKey: rule.fromPlanKey,
          toPlanKeys: Array.isArray(rule.toPlanKeys) ? rule.toPlanKeys : [],
          enabled: rule.enabled !== false
        }))
      : [],
    exchangeRateKesPerUsd: Number.isFinite(doc.exchangeRateKesPerUsd)
      ? doc.exchangeRateKesPerUsd
      : null,
    updatedAt: doc.updatedAt || null
  };
}

async function getOrCreateSettings() {
  return PlatformSetting.findOneAndUpdate(
    { key: "platform" },
    { $setOnInsert: { key: "platform" } },
    { returnDocument: "after", upsert: true, setDefaultsOnInsert: true }
  );
}

router.get("/", async (req, res) => {
  try {
    const settings = await getOrCreateSettings();
    return res.json({ success: true, data: publicSettings(settings) });
  } catch (error) {
    console.error("Admin settings read failed:", error.message);
    return res.status(500).json({ success: false, message: "Could not load platform settings." });
  }
});

router.put("/", requireFounder, async (req, res) => {
  try {
    const body = req.body || {};
    const allowed = [
      "registrationEnabled",
      "maintenanceMode",
      "exchangeRateKesPerUsd",
      "membershipUpgradesEnabled",
      "membershipUpgradePricingRule",
      "membershipUpgradeRules"
    ];
    const keys = Object.keys(body);

    if (!keys.length || keys.some(key => !allowed.includes(key))) {
      return res.status(400).json({
        success: false,
        message: "Unsupported platform settings were supplied."
      });
    }

    for (const key of keys) {
      if (key === "exchangeRateKesPerUsd") {
        const rate = body[key];
        if (
          typeof rate !== "number" ||
          !Number.isFinite(rate) ||
          rate < 1 ||
          rate > 1000 ||
          Math.round(rate * 10000) !== rate * 10000
        ) {
          return res.status(400).json({
            success: false,
            message: "Exchange rate must be a number from 1 to 1000 KES per USD, with at most four decimal places."
          });
        }
      } else if (["registrationEnabled", "maintenanceMode", "membershipUpgradesEnabled"].includes(key) &&
                 typeof body[key] !== "boolean") {
        return res.status(400).json({
          success: false,
          message: `${key} must be a boolean value.`
        });
      }
    }

    if (
      body.membershipUpgradePricingRule !== undefined &&
      body.membershipUpgradePricingRule !== "price_difference"
    ) {
      return res.status(400).json({
        success: false,
        message: "membershipUpgradePricingRule must be price_difference."
      });
    }

    if (body.membershipUpgradeRules !== undefined) {
      if (!Array.isArray(body.membershipUpgradeRules)) {
        return res.status(400).json({
          success: false,
          message: "membershipUpgradeRules must be an array."
        });
      }

      const seenSources = new Set();
      for (const rule of body.membershipUpgradeRules) {
        if (!rule || typeof rule !== "object" ||
            typeof rule.fromPlanKey !== "string" ||
            !/^[a-zA-Z0-9_-]{1,60}$/.test(rule.fromPlanKey.trim()) ||
            !Array.isArray(rule.toPlanKeys) ||
            !rule.toPlanKeys.length ||
            typeof rule.enabled !== "boolean") {
          return res.status(400).json({
            success: false,
            message: "Each membership upgrade rule requires fromPlanKey, a non-empty toPlanKeys array, and enabled."
          });
        }

        const fromPlanKey = rule.fromPlanKey.trim().toLowerCase();
        if (seenSources.has(fromPlanKey)) {
          return res.status(400).json({
            success: false,
            message: "Each source membership can only have one upgrade rule."
          });
        }
        seenSources.add(fromPlanKey);

        const destinations = rule.toPlanKeys.map(value =>
          typeof value === "string" ? value.trim().toLowerCase() : ""
        );
        if (
          destinations.some(value => !/^[a-z0-9_-]{1,60}$/.test(value)) ||
          new Set(destinations).size !== destinations.length
        ) {
          return res.status(400).json({
            success: false,
            message: "Membership upgrade destinations must be unique valid plan keys."
          });
        }

        rule.fromPlanKey = fromPlanKey;
        rule.toPlanKeys = destinations;
      }
    }

    const settings = await getOrCreateSettings();
    const before = publicSettings(settings);

    for (const key of keys) settings[key] = body[key];
    settings.updatedBy = req.user._id;
    await settings.save();

    const after = publicSettings(settings);
    const changed = keys.filter(key => before[key] !== after[key]);

    if (changed.length) {
      await AdminAuditLog.create({
        adminId: req.user._id,
        targetUserId: req.user._id,
        action: "platform_settings_updated",
        reason: "Updated platform settings: " + changed.join(", "),
        before,
        after,
        ipAddress: String(req.ip || "").slice(0, 100)
      });
    }

    return res.json({
      success: true,
      message: changed.length ? "Platform settings saved." : "No settings changed.",
      data: after
    });
  } catch (error) {
    console.error("Admin settings update failed:", error.message);
    return res.status(500).json({ success: false, message: "Could not save platform settings." });
  }
});

module.exports = router;
