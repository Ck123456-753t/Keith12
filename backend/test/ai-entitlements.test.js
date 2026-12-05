const test = require("node:test");
const assert = require("node:assert/strict");
const entitlementService = require("../src/services/aiEntitlements");
const providers = require("../src/services/aiProviderRegistry");
const AIEntitlement = require("../src/models/AIEntitlement");
const AIUsageLimit = require("../src/models/AIUsageLimit");

test("AI plan catalogue is configurable, independent of Workspace membership, and has no prices", () => {
  const before = process.env.AI_PLANS_JSON;
  process.env.AI_PLANS_JSON = JSON.stringify({ personal: { enabled: true, monthlyRequestAllowance: 20, monthlyTokenAllowance: 10000, models: ["m1"], divisions: ["assistant"], fileStorageBytes: 1000, projectLimit: 4, maxRequestsPerMinute: 6 } });
  try {
    const plans = entitlementService.loadPlans();
    assert.equal(plans.personal.monthlyRequestAllowance, 20);
    assert.equal(plans.personal.projectLimit, 4);
    assert.equal("price" in plans.personal, false);
    assert.equal(plans.enterprise.enabled, false);
  } finally { if (before === undefined) delete process.env.AI_PLANS_JSON; else process.env.AI_PLANS_JSON = before; }
});

test("invalid plan configuration fails closed", () => {
  const before = process.env.AI_PLANS_JSON;
  process.env.AI_PLANS_JSON = "{";
  try { assert.throws(() => entitlementService.loadPlans(), /valid JSON/); }
  finally { if (before === undefined) delete process.env.AI_PLANS_JSON; else process.env.AI_PLANS_JSON = before; }
});

test("division configuration disables and constrains model capabilities", () => {
  providers.applyAdminConfiguration({ divisions: { code: { enabled: false, requiredModelCapabilities: ["text", "tools"], allowedModelIds: ["limited"] } } });
  assert.equal(providers.divisionPolicies.code.enabled, false);
  assert.deepEqual(providers.divisionPolicies.code.requiredModelCapabilities, ["text", "tools"]);
  providers.applyAdminConfiguration({});
  assert.notEqual(providers.divisionPolicies.code.enabled, false);
});

test("entitlement and usage-limit models have scoped unique keys", () => {
  assert.ok(AIEntitlement.schema.path("workspaceUserId").options.unique);
  assert.ok(AIEntitlement.schema.path("planId"));
  assert.ok(AIUsageLimit.schema.indexes().some(([keys, options]) => keys.scope === 1 && keys.key === 1 && options.unique));
});