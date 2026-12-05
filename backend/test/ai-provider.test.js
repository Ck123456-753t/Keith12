const test = require("node:test");
const assert = require("node:assert/strict");
const providers = require("../src/services/aiProviderRegistry");

test("provider catalogue is unavailable without server-side credentials", () => {
  const key = process.env.AI_OPENAI_API_KEY;
  delete process.env.AI_OPENAI_API_KEY;
  try {
    assert.deepEqual(providers.models(), []);
  } finally { if (key !== undefined) process.env.AI_OPENAI_API_KEY = key; }
});

test("division policies expose all divisions while availability follows configured models", () => {
  assert.equal(providers.DIVISIONS.length, 11);
  assert.equal(providers.divisionPolicies.assistant.id, "assistant");
  assert.equal(providers.divisionCatalogue().every(division => division.available === false), true);
});

test("division catalogue gives every division distinct instructions and honest capability states", () => {
  const catalogue = providers.divisionCatalogue();
  assert.equal(catalogue.length, 11);
  assert.equal(new Set(catalogue.map(item => item.id)).size, 11);
  for (const division of catalogue) {
    assert.ok(division.name && division.description && division.instructions);
    assert.ok(Array.isArray(division.capabilities));
    assert.ok(division.capabilities.every(capability => ["operational", "operational_with_limitations", "awaiting_external_integration", "not_implemented"].includes(capability.status)));
  }
  assert.notEqual(catalogue.find(item => item.id === "studio").instructions, catalogue.find(item => item.id === "creative").instructions);
  assert.equal(catalogue.find(item => item.id === "research").capabilities.find(item => item.id === "external-search").status, "awaiting_external_integration");
});

test("provider errors are normalized when no provider is configured", async () => {
  const key = process.env.AI_OPENAI_API_KEY;
  delete process.env.AI_OPENAI_API_KEY;
  try {
    await assert.rejects(() => providers.generate({ messages: [] }), error => error.code === "PROVIDER_UNAVAILABLE");
  } finally { if (key !== undefined) process.env.AI_OPENAI_API_KEY = key; }
});