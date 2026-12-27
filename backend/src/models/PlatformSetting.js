"use strict";
const mongoose = require("mongoose");

const membershipUpgradeRuleSchema = new mongoose.Schema({
  fromPlanKey: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
    match: /^[a-z0-9_-]{1,60}$/
  },
  toPlanKeys: {
    type: [{
      type: String,
      trim: true,
      lowercase: true,
      match: /^[a-z0-9_-]{1,60}$/
    }],
    required: true,
    validate: {
      validator: values =>
        Array.isArray(values) &&
        values.length > 0 &&
        new Set(values).size === values.length,
      message: "Each membership upgrade rule must allow at least one destination plan."
    }
  },
  enabled: { type: Boolean, default: true, required: true }
}, { _id: false });

const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, default: "platform", immutable: true },
  registrationEnabled: { type: Boolean, default: true, required: true },
  maintenanceMode: { type: Boolean, default: false, required: true },
  membershipUpgradesEnabled: { type: Boolean, default: true, required: true },
  membershipUpgradePricingRule: {
    type: String,
    enum: ["price_difference"],
    default: "price_difference",
    required: true
  },
  membershipUpgradeRules: {
    type: [membershipUpgradeRuleSchema],
    default: []
  },
  exchangeRateKesPerUsd: {
    type: Number,
    default: null,
    min: 1,
    max: 1000
  },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }
}, { timestamps: true, versionKey: false });

module.exports = mongoose.model("PlatformSetting", schema);
