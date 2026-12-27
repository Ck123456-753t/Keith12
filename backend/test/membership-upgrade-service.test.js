"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const MembershipPurchase = require("../src/models/MembershipPurchase");
const {
  assertUpgradeAllowed,
  calculateUpgradeAmountCents,
  getUpgradeQuote,
  getUpgradeQuoteForPurchase
} = require("../src/services/membershipUpgradeService");

function id() {
  return new mongoose.Types.ObjectId();
}

function lean(value) {
  return { lean: async () => value };
}

function modelsFor({ current, destination, currentPlan, settings }) {
  return {
    Membership: {
      findOne() {
        return {
          sort() {
            return lean(current);
          }
        };
      }
    },
    MembershipPlan: {
      findOne(query) {
        return lean(String(query._id) === String(destination._id)
          ? destination
          : currentPlan);
      }
    },
    PlatformSetting: {
      findOne() {
        return lean(settings);
      }
    }
  };
}

function quoteFixture({ currentPriceCents, destinationPriceCents }) {
  const currentPlanId = id();
  const destinationPlanId = id();
  const current = {
    _id: id(),
    planId: currentPlanId,
    planKey: "current",
    priceCents: currentPriceCents,
    status: "active",
    startsAt: new Date("2026-01-01T00:00:00.000Z"),
    expiresAt: new Date("2027-01-01T00:00:00.000Z"),
    services: ["data-entry"]
  };
  const currentPlan = {
    _id: currentPlanId,
    key: "current",
    name: "Current plan",
    priceCents: currentPriceCents,
    durationDays: 30,
    services: ["data-entry"],
    mpesaAmountKes: 100
  };
  const destination = {
    _id: destinationPlanId,
    key: "destination",
    name: "Destination plan",
    description: "Upgrade destination",
    priceCents: destinationPriceCents,
    durationDays: 30,
    services: ["data-entry", "transcription"],
    mpesaAmountKes: 200,
    active: true
  };
  const settings = {
    key: "platform",
    membershipUpgradesEnabled: true,
    membershipUpgradePricingRule: "price_difference",
    membershipUpgradeRules: [],
    exchangeRateKesPerUsd: 130
  };

  return {
    userId: id(),
    destinationPlanId,
    current,
    destination,
    currentPlan,
    settings,
    models: modelsFor({ current, destination, currentPlan, settings })
  };
}

test("authoritative upgrade quotes use the destination-minus-current price difference", async () => {
  const cases = [
    [1150, 2300, 1150, 11.5],
    [1150, 2500, 1350, 13.5],
    [2300, 3500, 1200, 12]
  ];

  for (const [currentPriceCents, destinationPriceCents, expectedCents, expectedAmount] of cases) {
    const fixture = quoteFixture({ currentPriceCents, destinationPriceCents });
    const quote = await getUpgradeQuote({
      userId: fixture.userId,
      destinationMembershipId: fixture.destinationPlanId,
      now: new Date("2026-06-01T00:00:00.000Z"),
      models: fixture.models
    });

    assert.equal(quote.amountCents, expectedCents);
    assert.equal(quote.amount, expectedAmount);
    assert.equal(quote.currency, "USD");
    assert.equal(quote.expectedAmountKes, 100);
    assert.equal(quote.paymentAvailable, true);
  }
});

test("same and lower-priced destinations are rejected", () => {
  const currentPlanId = id();
  const current = {
    planId: currentPlanId,
    planKey: "current",
    priceCents: 2300
  };

  assert.throws(
    () => assertUpgradeAllowed({
      settings: { membershipUpgradesEnabled: true },
      current,
      destination: {
        _id: currentPlanId,
        key: "current",
        priceCents: 2300
      }
    }),
    error => error.code === "SAME_MEMBERSHIP_LEVEL"
  );

  assert.throws(
    () => assertUpgradeAllowed({
      settings: { membershipUpgradesEnabled: true },
      current,
      destination: {
        _id: id(),
        key: "lower",
        priceCents: 1150
      }
    }),
    error => error.code === "LOWER_MEMBERSHIP_LEVEL"
  );
});

test("disabled upgrades and disallowed routes are rejected by policy", () => {
  const current = {
    planId: id(),
    planKey: "current",
    priceCents: 1150
  };
  const destination = {
    _id: id(),
    key: "destination",
    priceCents: 2300
  };

  assert.throws(
    () => assertUpgradeAllowed({
      settings: { membershipUpgradesEnabled: false },
      current,
      destination
    }),
    error => error.code === "UPGRADES_DISABLED"
  );

  assert.throws(
    () => assertUpgradeAllowed({
      settings: {
        membershipUpgradesEnabled: true,
        membershipUpgradeRules: [{
          fromPlanKey: "current",
          toPlanKeys: ["other"],
          enabled: true
        }]
      },
      current,
      destination
    }),
    error => error.code === "UPGRADE_NOT_PERMITTED"
  );
});

test("purchase revalidation rejects a source membership that changed after quoting", async () => {
  const fixture = quoteFixture({
    currentPriceCents: 1150,
    destinationPriceCents: 2300
  });

  await assert.rejects(
    getUpgradeQuoteForPurchase({
      userId: fixture.userId,
      sourceMembershipId: id(),
      destinationMembershipId: fixture.destinationPlanId,
      models: fixture.models
    }),
    error => error.code === "MEMBERSHIP_CHANGED"
  );
});

test("ordinary purchases snapshot their full payable amount while upgrades require a separate snapshot", () => {
  const common = {
    purchaserUserId: id(),
    planId: id(),
    planKey: "current",
    idempotencyKey: "snapshot-test-new",
    priceCents: 1150,
    currency: "USD",
    paymentMethod: "wallet",
    durationDays: 30,
    services: ["data-entry"],
    commissionEnabledSnapshot: false,
    commissionAmountsCentsSnapshot: [0, 0, 0, 0],
    paymentStatus: "pending"
  };
  const ordinary = new MembershipPurchase(common);
  assert.equal(ordinary.purchaseType, "new");
  assert.equal(ordinary.paymentAmountCents, 1150);
  assert.equal(ordinary.validateSync(), undefined);

  const upgrade = new MembershipPurchase({
    ...common,
    idempotencyKey: "snapshot-test-upgrade",
    purchaseType: "upgrade",
    sourceMembershipId: id(),
    sourcePlanKey: "current",
    sourcePriceCents: 1150,
    planKey: "destination",
    planId: id(),
    priceCents: 2300,
    paymentAmountCents: 1150,
    paymentMethod: "daraja",
    expectedAmountKes: 100,
    phoneNumber: "254712345678"
  });
  assert.equal(upgrade.paymentAmountCents, 1150);
  assert.equal(upgrade.validateSync(), undefined);

  const incompleteUpgrade = new MembershipPurchase({
    ...common,
    idempotencyKey: "snapshot-test-missing",
    purchaseType: "upgrade",
    paymentMethod: "daraja",
    expectedAmountKes: 100,
    phoneNumber: "254712345678"
  });
  assert.ok(incompleteUpgrade.validateSync()?.errors.paymentAmountCents);
});

test("upgrade amount calculation rejects non-positive differences", () => {
  assert.equal(
    calculateUpgradeAmountCents({ priceCents: 1150 }, { priceCents: 2300 }),
    1150
  );
  assert.throws(
    () => calculateUpgradeAmountCents({ priceCents: 2300 }, { priceCents: 2300 }),
    error => error.code === "INVALID_UPGRADE_AMOUNT"
  );
});