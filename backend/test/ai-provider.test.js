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

test("division policies distinguish configured text service from unavailable specialties", () => {
  assert.equal(providers.DIVISIONS.length, 11);
  assert.equal(providers.divisionPolicies.assistant.available, true);
  assert.equal(providers.divisionPolicies.code.available, false);
  assert.match(providers.divisionPolicies.automations.unavailableReason, /not configured/i);
});

test("provider errors are normalized when no provider is configured", async () => {
  const key = process.env.AI_OPENAI_API_KEY;
  delete process.env.AI_OPENAI_API_KEY;
  try {
    await assert.rejects(() => providers.generate({ messages: [] }), error => error.code === "PROVIDER_UNAVAILABLE");
  } finally { if (key !== undefined) process.env.AI_OPENAI_API_KEY = key; }
});