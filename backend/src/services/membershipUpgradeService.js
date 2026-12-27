"use strict";

const mongoose = require("mongoose");
const Membership = require("../models/Membership");
const MembershipPlan = require("../models/MembershipPlan");
const PlatformSetting = require("../models/PlatformSetting");

const DAY_MS = 86400000;

function codedError(code, message = code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function serializePlan(plan) {
  return {
    id: String(plan._id),
    key: plan.key,
    name: plan.name,
    description: plan.description || "",
    price: Number((plan.priceCents / 100).toFixed(2)),
    priceCents: plan.priceCents,
    currency: "USD",
    durationDays: plan.durationDays,
    services: Array.isArray(plan.services) ? plan.services : [],
    mpesaAmountKes: plan.mpesaAmountKes ?? null
  };
}

function serializeMembership(membership, plan = null) {
  return {
    id: String(membership._id),
    planId: String(membership.planId),
    planKey: membership.planKey,
    planName: plan?.name || membership.planKey,
    price: Number((membership.priceCents / 100).toFixed(2)),
    priceCents: membership.priceCents,
    currency: "USD",
    status: membership.status,
    startsAt: membership.startsAt,
    expiresAt: membership.expiresAt,
    services: Array.isArray(membership.services) ? membership.services : []
  };
}

function normalizeRules(rules) {
  if (!Array.isArray(rules)) return [];

  return rules
    .filter(rule => rule && typeof rule.fromPlanKey === "string")
    .map(rule => ({
      fromPlanKey: rule.fromPlanKey.trim().toLowerCase(),
      toPlanKeys: Array.isArray(rule.toPlanKeys)
        ? rule.toPlanKeys.map(value => String(value).trim().toLowerCase())
        : [],
      enabled: rule.enabled !== false
    }))
    .filter(rule => rule.fromPlanKey && rule.toPlanKeys.length);
}

function assertUpgradeAllowed({ settings, current, destination }) {
  if (settings?.membershipUpgradesEnabled === false) {
    throw codedError(
      "UPGRADES_DISABLED",
      "Membership upgrades are currently disabled."
    );
  }

  if (String(current.planId) === String(destination._id)) {
    throw codedError(
      "SAME_MEMBERSHIP_LEVEL",
      "You are already on this membership level."
    );
  }

  if (
    !Number.isSafeInteger(current.priceCents) ||
    !Number.isSafeInteger(destination.priceCents) ||
    destination.priceCents <= current.priceCents
  ) {
    throw codedError(
      "LOWER_MEMBERSHIP_LEVEL",
      "You can only upgrade to a higher-priced membership level."
    );
  }

  const rules = normalizeRules(settings?.membershipUpgradeRules);
  if (rules.length) {
    const rule = rules.find(item => item.fromPlanKey === current.planKey);
    if (!rule || !rule.enabled || !rule.toPlanKeys.includes(destination.key)) {
      throw codedError(
        "UPGRADE_NOT_PERMITTED",
        "This membership level is not permitted by the upgrade policy."
      );
    }
  }

  if (settings?.membershipUpgradePricingRule !== "price_difference" &&
      settings?.membershipUpgradePricingRule !== undefined) {
    throw codedError(
      "INVALID_UPGRADE_PRICING_RULE",
      "The membership upgrade pricing configuration is invalid."
    );
  }
}

function calculateUpgradeAmountCents(current, destination) {
  const amountCents = destination.priceCents - current.priceCents;
  if (!Number.isSafeInteger(amountCents) || amountCents < 1) {
    throw codedError("INVALID_UPGRADE_AMOUNT", "The upgrade amount could not be calculated.");
  }
  return amountCents;
}

function calculateUpgradeAmountKes({ currentPlan, destinationPlan, amountCents, settings }) {
  const currentAmountKes = currentPlan?.mpesaAmountKes;
  const destinationAmountKes = destinationPlan?.mpesaAmountKes;

  if (
    Number.isSafeInteger(currentAmountKes) && currentAmountKes > 0 &&
    Number.isSafeInteger(destinationAmountKes) && destinationAmountKes > currentAmountKes
  ) {
    return destinationAmountKes - currentAmountKes;
  }

  const rate = settings?.exchangeRateKesPerUsd;
  if (typeof rate === "number" && Number.isFinite(rate) && rate > 0) {
    return Math.max(1, Math.round((amountCents / 100) * rate));
  }

  return null;
}

async function getUpgradeQuote({
  userId,
  destinationMembershipId,
  now = new Date(),
  models = {}
} = {}) {
  const MembershipModel = models.Membership || Membership;
  const MembershipPlanModel = models.MembershipPlan || MembershipPlan;
  const PlatformSettingModel = models.PlatformSetting || PlatformSetting;

  if (!mongoose.isValidObjectId(userId)) {
    throw codedError("UNAUTHORIZED", "A signed-in member is required.");
  }
  if (!mongoose.isValidObjectId(destinationMembershipId)) {
    throw codedError("INVALID_DESTINATION_MEMBERSHIP", "Select a valid destination membership.");
  }

  const current = await MembershipModel.findOne({
    userId,
    status: "active",
    startsAt: { $lte: now },
    expiresAt: { $gt: now }
  })
    .sort({ expiresAt: -1, _id: -1 })
    .lean();

  if (!current) {
    throw codedError(
      "ACTIVE_MEMBERSHIP_REQUIRED",
      "An active membership is required before upgrading."
    );
  }

  const [destination, currentPlan, settings] = await Promise.all([
    MembershipPlanModel.findOne({ _id: destinationMembershipId, active: true }).lean(),
    MembershipPlanModel.findOne({ _id: current.planId }).lean(),
    PlatformSettingModel.findOne({ key: "platform" }).lean()
  ]);

  if (!destination) {
    throw codedError("DESTINATION_UNAVAILABLE", "This destination membership is unavailable.");
  }
  if (!currentPlan) {
    throw codedError("CURRENT_PLAN_UNAVAILABLE", "Your current membership configuration could not be verified.");
  }

  assertUpgradeAllowed({ settings, current, destination });
  const amountCents = calculateUpgradeAmountCents(current, destination);
  const amountKes = calculateUpgradeAmountKes({
    currentPlan,
    destinationPlan: destination,
    amountCents,
    settings
  });

  return {
    quoteVersion: 1,
    currentMembership: serializeMembership(current, currentPlan),
    destinationMembership: serializePlan(destination),
    amountCents,
    amount: Number((amountCents / 100).toFixed(2)),
    currency: "USD",
    expectedAmountKes: amountKes,
    paymentAvailable: Number.isSafeInteger(amountKes) && amountKes > 0,
    pricingRule: settings?.membershipUpgradePricingRule || "price_difference",
    quotedAt: now
  };
}

async function getUpgradeQuoteForPurchase({
  userId,
  sourceMembershipId,
  destinationMembershipId,
  now = new Date(),
  models = {}
} = {}) {
  const quote = await getUpgradeQuote({
    userId,
    destinationMembershipId,
    now,
    models
  });

  if (sourceMembershipId &&
      String(quote.currentMembership.id) !== String(sourceMembershipId)) {
    throw codedError(
      "MEMBERSHIP_CHANGED",
      "Your active membership changed. Request a new upgrade quote."
    );
  }

  return quote;
}

module.exports = {
  DAY_MS,
  codedError,
  calculateUpgradeAmountCents,
  calculateUpgradeAmountKes,
  getUpgradeQuote,
  getUpgradeQuoteForPurchase,
  assertUpgradeAllowed
};