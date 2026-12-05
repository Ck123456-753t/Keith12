const test = require("node:test");
const assert = require("node:assert/strict");
const { Readable } = require("node:stream");
const providers = require("../src/services/aiProviderRegistry");
const { buildContext } = require("../src/services/aiContext");

function responseSSE(data, status = 200) {
  const body = Readable.toWeb(Readable.from([data]));
  return { ok: status >= 200 && status < 300, status, body };
}
function sse(...packets) { return packets.map(packet => `data: ${typeof packet === "string" ? packet : JSON.stringify(packet)}\n\n`).join(""); }

test("model registry only advertises explicitly configured providers and models", t => {
  const names = ["AI_OPENAI_API_KEY", "AI_OPENAI_MODELS", "AI_ANTHROPIC_API_KEY", "AI_ANTHROPIC_MODELS", "AI_GEMINI_API_KEY", "AI_GEMINI_MODELS", "AI_DEFAULT_MODEL"];
  const before = Object.fromEntries(names.map(name => [name, process.env[name]]));
  t.after(() => names.forEach(name => before[name] === undefined ? delete process.env[name] : process.env[name] = before[name]));
  names.forEach(name => delete process.env[name]);
  process.env.AI_OPENAI_API_KEY = "test-key";
  process.env.AI_OPENAI_MODELS = "actual-model|Configured test model";
  process.env.AI_DEFAULT_MODEL = "actual-model";
  assert.deepEqual(providers.models().map(model => [model.id, model.provider, model.isDefault]), [["actual-model", "openai-compatible", true]]);
  assert.throws(() => providers.selectModel("unconfigured-model"), error => error.code === "MODEL_UNAVAILABLE");
});

test("OpenAI-compatible adapter formats stream request and normalizes text/usage", async t => {
  const names = ["AI_OPENAI_API_KEY", "AI_OPENAI_MODELS"];
  const before = Object.fromEntries(names.map(name => [name, process.env[name]]));
  t.after(() => names.forEach(name => before[name] === undefined ? delete process.env[name] : process.env[name] = before[name]));
  process.env.AI_OPENAI_API_KEY = "not-a-real-key"; process.env.AI_OPENAI_MODELS = "test-openai";
  const originalFetch = global.fetch; let request;
  global.fetch = async (url, init) => { request = { url, init, body: JSON.parse(init.body) }; return responseSSE(sse({ choices: [{ delta: { content: "hello" } }] }, { choices: [{ delta: { content: " world" } }] }, { choices: [], usage: { prompt_tokens: 4, completion_tokens: 2 } }, "[DONE]")); };
  t.after(() => { global.fetch = originalFetch; });
  const chunks = [];
  const result = await providers.generate({ model: "test-openai", messages: [{ role: "user", content: "hi" }], onChunk: chunk => chunks.push(chunk) });
  assert.equal(request.url, "https://api.openai.com/v1/chat/completions");
  assert.equal(request.body.stream, true); assert.equal(request.body.stream_options.include_usage, true);
  assert.deepEqual(chunks, ["hello", " world"]); assert.equal(result.text, "hello world"); assert.equal(result.inputTokens, 4);
});

test("Anthropic adapter uses Messages format and normalizes its event stream", async t => {
  const names = ["AI_ANTHROPIC_API_KEY", "AI_ANTHROPIC_MODELS"];
  const before = Object.fromEntries(names.map(name => [name, process.env[name]]));
  t.after(() => names.forEach(name => before[name] === undefined ? delete process.env[name] : process.env[name] = before[name]));
  process.env.AI_ANTHROPIC_API_KEY = "test-key"; process.env.AI_ANTHROPIC_MODELS = "claude-test";
  const originalFetch = global.fetch; let request;
  global.fetch = async (url, init) => { request = { url, init, body: JSON.parse(init.body) }; return responseSSE(sse({ type: "message_start", message: { usage: { input_tokens: 7 } } }, { type: "content_block_delta", delta: { type: "text_delta", text: "claude" } }, { type: "message_delta", usage: { output_tokens: 3 } }, { type: "message_stop" })); };
  t.after(() => { global.fetch = originalFetch; });
  const result = await providers.generate({ model: "claude-test", messages: [{ role: "system", content: "policy" }, { role: "user", content: "hi" }] });
  assert.match(request.url, /\/v1\/messages$/); assert.equal(request.init.headers["x-api-key"], "test-key");
  assert.equal(request.body.system, "policy"); assert.equal(request.body.stream, true); assert.equal(result.text, "claude");
  assert.equal(result.inputTokens, 7); assert.equal(result.outputTokens, 3);
});

test("Gemini adapter uses generate-content REST body and SSE candidate usage", async t => {
  const names = ["AI_GEMINI_API_KEY", "AI_GEMINI_MODELS"];
  const before = Object.fromEntries(names.map(name => [name, process.env[name]]));
  t.after(() => names.forEach(name => before[name] === undefined ? delete process.env[name] : process.env[name] = before[name]));
  process.env.AI_GEMINI_API_KEY = "test-key"; process.env.AI_GEMINI_MODELS = "gemini-test";
  const originalFetch = global.fetch; let request;
  global.fetch = async (url, init) => { request = { url, init, body: JSON.parse(init.body) }; return responseSSE(sse({ candidates: [{ content: { parts: [{ text: "gemini" }] } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 2 } })); };
  t.after(() => { global.fetch = originalFetch; });
  const result = await providers.generate({ model: "gemini-test", messages: [{ role: "system", content: "policy" }, { role: "assistant", content: "prior" }, { role: "user", content: "hi" }] });
  assert.match(request.url, /models\/gemini-test:streamGenerateContent\?alt=sse$/); assert.equal(request.init.headers["x-goog-api-key"], "test-key");
  assert.equal(request.body.systemInstruction.parts[0].text, "policy"); assert.equal(request.body.contents[0].role, "model");
  assert.equal(result.text, "gemini"); assert.equal(result.inputTokens, 5); assert.equal(result.outputTokens, 2);
});

test("provider response stream interruption fails instead of returning a completed response", async t => {
  const names = ["AI_OPENAI_API_KEY", "AI_OPENAI_MODELS"];
  const before = Object.fromEntries(names.map(name => [name, process.env[name]]));
  t.after(() => names.forEach(name => before[name] === undefined ? delete process.env[name] : process.env[name] = before[name]));
  process.env.AI_OPENAI_API_KEY = "test-key"; process.env.AI_OPENAI_MODELS = "interrupted";
  const originalFetch = global.fetch;
  global.fetch = async () => ({ ok: true, status: 200, body: new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n')); controller.error(new Error("network lost")); } }) });
  t.after(() => { global.fetch = originalFetch; });
  await assert.rejects(() => providers.generate({ model: "interrupted", messages: [{ role: "user", content: "hi" }] }), error => error.code === "PROVIDER_ERROR");
});

test("context builder bounds history and retains recent turns only", () => {
  const history = Array.from({ length: 20 }, (_, index) => ({ role: index % 2 ? "assistant" : "user", content: `turn-${index}-` + "x".repeat(200) }));
  const result = buildContext({ system: "safety", history, model: { contextWindow: 300, maxInputTokens: 240, maxOutputTokens: 60 }, currentUserContent: "current" });
  assert.equal(result.messages[0].content, "safety"); assert.equal(result.truncated, true);
  assert.ok(result.estimatedInputTokens <= result.budget); assert.match(result.messages.at(-1).content, /turn-19/);
});

test("provider request can be cancelled before response completes", async t => {
  const names = ["AI_OPENAI_API_KEY", "AI_OPENAI_MODELS"];
  const before = Object.fromEntries(names.map(name => [name, process.env[name]]));
  t.after(() => names.forEach(name => before[name] === undefined ? delete process.env[name] : process.env[name] = before[name]));
  process.env.AI_OPENAI_API_KEY = "test-key"; process.env.AI_OPENAI_MODELS = "cancel-test";
  const originalFetch = global.fetch;
  global.fetch = (_url, { signal }) => new Promise((resolve, reject) => signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })), { once: true }));
  t.after(() => { global.fetch = originalFetch; });
  const controller = new AbortController(); const pending = providers.generate({ model: "cancel-test", messages: [{ role: "user", content: "hi" }], signal: controller.signal });
  setTimeout(() => controller.abort(), 5);
  await assert.rejects(() => pending, error => error.code === "PROVIDER_ABORTED");
});

test("fallback is opt-in, records actual model, and never replaces explicit selection silently", async t => {
  const names = ["AI_OPENAI_API_KEY", "AI_OPENAI_MODELS", "AI_DEFAULT_MODEL", "AI_FALLBACK_MODELS"];
  const before = Object.fromEntries(names.map(name => [name, process.env[name]]));
  t.after(() => names.forEach(name => before[name] === undefined ? delete process.env[name] : process.env[name] = before[name]));
  process.env.AI_OPENAI_API_KEY = "test-key"; process.env.AI_OPENAI_MODELS = "primary,secondary"; process.env.AI_DEFAULT_MODEL = "primary"; process.env.AI_FALLBACK_MODELS = "secondary";
  const primary = providers.adapters.get("openai-compatible");
  const originalGenerate = primary.generate;
  const fallback = providers.adapters.get("anthropic");
  const originalFallback = fallback.generate;
  primary.generate = async options => {
    if (options.model === "primary") throw Object.assign(new Error("temporarily unavailable"), { code: "PROVIDER_ERROR", retryable: true });
    return originalGenerate(options);
  };
  // The fallback model is intentionally registered as an OpenAI-compatible model here.
  const originalFetch = global.fetch;
  global.fetch = async () => responseSSE(sse({ choices: [{ delta: { content: "fallback response" } }] }, "[DONE]"));
  t.after(() => { primary.generate = originalGenerate; fallback.generate = originalFallback; global.fetch = originalFetch; });
  const result = await providers.generate({ model: "primary", fallback: true, messages: [{ role: "user", content: "hi" }] });
  assert.equal(result.requestedModel, "primary"); assert.equal(result.model, "secondary"); assert.equal(result.fallbackUsed, true);
  await assert.rejects(() => providers.generate({ model: "primary", fallback: false, messages: [] }), error => error.code === "PROVIDER_ERROR");
});

test("timeout aborts a stalled provider request", async t => {
  const names = ["AI_OPENAI_API_KEY", "AI_OPENAI_MODELS", "AI_PROVIDER_TIMEOUT_MS"];
  const before = Object.fromEntries(names.map(name => [name, process.env[name]]));
  t.after(() => names.forEach(name => before[name] === undefined ? delete process.env[name] : process.env[name] = before[name]));
  process.env.AI_OPENAI_API_KEY = "test-key"; process.env.AI_OPENAI_MODELS = "timeout-test"; process.env.AI_PROVIDER_TIMEOUT_MS = "10";
  const originalFetch = global.fetch;
  global.fetch = (_url, { signal }) => new Promise((resolve, reject) => signal.addEventListener("abort", () => reject(Object.assign(new Error("timeout"), { name: "AbortError" })), { once: true }));
  t.after(() => { global.fetch = originalFetch; });
  await assert.rejects(() => providers.generate({ model: "timeout-test", messages: [{ role: "user", content: "hi" }] }), error => error.code === "PROVIDER_ABORTED");
});

test("all requested provider adapters are independently registered", () => {
  for (const id of ["gemini", "grok", "groq", "openai", "anthropic", "openrouter", "mistral", "deepseek"]) {
    assert.equal(typeof providers.adapters.get(id)?.generate, "function", `${id} adapter`);
  }
  assert.notEqual(providers.adapters.get("grok"), providers.adapters.get("groq"));
});

test("numbered credentials are selectable and never exposed as secret values", async t => {
  const names = ["AI_GROQ_API_KEY_1", "AI_GROQ_API_KEY_2", "AI_GROQ_MODELS"];
  const before = Object.fromEntries(names.map(name => [name, process.env[name]]));
  t.after(() => names.forEach(name => before[name] === undefined ? delete process.env[name] : process.env[name] = before[name]));
  process.env.AI_GROQ_API_KEY_1 = "invalid-secret-one";
  process.env.AI_GROQ_API_KEY_2 = "valid-secret-two";
  process.env.AI_GROQ_MODELS = "groq-test";
  const originalFetch = global.fetch; const seen = [];
  global.fetch = async (url, init) => {
    seen.push(init.headers.Authorization);
    if (seen.length === 1) return responseSSE("", 401);
    return responseSSE(sse({ choices: [{ delta: { content: "ok" } }] }, "[DONE]"));
  };
  t.after(() => { global.fetch = originalFetch; });
  const result = await providers.generate({ model: "groq-test", messages: [{ role: "user", content: "hi" }] });
  assert.equal(result.provider, "groq");
  assert.deepEqual(seen, ["Bearer invalid-secret-one", "Bearer valid-secret-two"]);
  assert.equal(JSON.stringify(providers.providers()).includes("invalid-secret-one"), false);
  assert.equal(JSON.stringify(providers.providers()).includes("valid-secret-two"), false);
});

test("operator moderation metadata is persisted with safe review states", () => {
  const Conversation = require("../src/models/AIConversation");
  const moderation = Conversation.schema.path("moderationStatus");
  assert.deepEqual(moderation.enumValues, ["unreviewed", "flagged", "cleared"]);
  assert.equal(Conversation.schema.path("moderationReason").options.maxlength, 500);
  assert.ok(Conversation.schema.indexes().some(([index]) => index.moderationStatus === 1 && index.lastActivityAt === -1));
});