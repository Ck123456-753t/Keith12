"use strict";

const DIVISIONS = ["assistant", "studio", "research", "learn", "work", "business", "code", "creative", "career", "files", "automations"];
const divisionPolicies = Object.fromEntries(DIVISIONS.map(id => [id, { available: id === "assistant", capabilities: id === "assistant" ? ["text", "streaming"] : [], unavailableReason: id === "assistant" ? null : "This division's specialized integrations are not configured yet." }]));
let adminConfiguration = { providers: {}, models: [], defaultModel: "", fallbackEnabled: false, fallbackModels: [] };

function applyAdminConfiguration(configuration = {}) {
  adminConfiguration = {
    providers: configuration.providers || {},
    models: Array.isArray(configuration.models) ? configuration.models : [],
    defaultModel: configuration.defaultModel || "",
    fallbackEnabled: configuration.fallbackEnabled === true,
    fallbackModels: Array.isArray(configuration.fallbackModels) ? configuration.fallbackModels : []
  };
}

function modelsFromEnv(provider) {
  const key = provider.toUpperCase().replace(/-/g, "_");
  const raw = process.env[`AI_${key}_MODELS`] || (key === "OPENAI" ? process.env.AI_OPENAI_MODEL || "" : "");
  return raw.split(",").map(s => s.trim()).filter(Boolean).map(entry => {
    const [id, displayName] = entry.split("|");
    return { id: id.trim(), displayName: (displayName || id).trim() };
  });
}

function modelCatalogue() {
  const providersConfig = [
    { id: "openai-compatible", env: "AI_OPENAI_API_KEY", models: modelsFromEnv("openai") },
    { id: "anthropic", env: "AI_ANTHROPIC_API_KEY", models: modelsFromEnv("anthropic") },
    { id: "gemini", env: "AI_GEMINI_API_KEY", models: modelsFromEnv("gemini") }
  ];
  const list = [];
  for (const provider of providersConfig) {
    const providerEnabled = adminConfiguration.providers[provider.id]?.enabled !== false;
    if (!process.env[provider.env] || !providerEnabled) continue;
    const declaredModels = [...provider.models];
    for (const configured of adminConfiguration.models.filter(model => model.provider === provider.id)) {
      const found = declaredModels.find(model => model.id === configured.id);
      if (found) Object.assign(found, configured);
      else declaredModels.push(configured);
    }
    for (const item of declaredModels) {
      const prefix = `AI_MODEL_${item.id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_`;
      const capabilities = item.capabilities || (process.env[`${prefix}CAPABILITIES`] || "text,streaming").split(",").map(x => x.trim()).filter(Boolean);
      const enabled = item.enabled !== false && process.env[`${prefix}ENABLED`] !== "false";
      list.push({
        provider: provider.id, id: item.id, providerModelId: item.providerModelId || item.id, displayName: item.displayName || item.id,
        capabilities,
        contextWindow: Number(item.contextWindow || process.env[`${prefix}CONTEXT_WINDOW`] || process.env.AI_MODEL_CONTEXT_WINDOW || 32768),
        maxInputTokens: Number(item.maxInputTokens || process.env[`${prefix}MAX_INPUT_TOKENS`] || process.env.AI_MAX_INPUT_TOKENS || 30000),
        maxOutputTokens: Number(item.maxOutputTokens || process.env[`${prefix}MAX_OUTPUT_TOKENS`] || process.env.AI_MAX_OUTPUT_TOKENS || 4096),
        inputPricePerMillion: Number(item.inputPricePerMillion ?? process.env[`${prefix}INPUT_PRICE_PER_MILLION`] ?? 0),
        outputPricePerMillion: Number(item.outputPricePerMillion ?? process.env[`${prefix}OUTPUT_PRICE_PER_MILLION`] ?? 0),
        available: enabled, administrativelyEnabled: enabled,
        streaming: capabilities.includes("streaming"), toolCalling: capabilities.includes("tools"), imageInput: capabilities.includes("image"),
        isDefault: (adminConfiguration.defaultModel || process.env.AI_DEFAULT_MODEL) === item.id
      });
    }
  }
  if (!list.some(model => model.isDefault) && adminConfiguration.defaultModel) {
    const configuredDefault = list.find(model => model.id === adminConfiguration.defaultModel && model.available);
    if (configuredDefault) configuredDefault.isDefault = true;
  }
  return list;
}

function normalizeError(error, provider) {
  if (error?.name === "AbortError") return Object.assign(new Error("AI provider request timed out or was cancelled."), { code: "PROVIDER_ABORTED", provider, retryable: false });
  if (["PROVIDER_UNAVAILABLE", "MODEL_UNAVAILABLE", "PROVIDER_ERROR", "PROVIDER_ABORTED"].includes(error?.code)) return error;
  return Object.assign(new Error("AI provider request failed."), { code: "PROVIDER_ERROR", provider, retryable: true, cause: error });
}

async function parseSSE(response, onData, signal) {
  if (!response.body) throw new Error("Provider returned an empty stream.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      if (signal?.aborted) throw Object.assign(new Error("Generation cancelled."), { name: "AbortError" });
      const { value, done } = await reader.read();
      buffer += decoder.decode(value ? (typeof value === "string" ? new TextEncoder().encode(value) : value) : new Uint8Array(), { stream: !done });
      let boundary;
      while ((boundary = buffer.search(/\r?\n\r?\n/)) >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary).replace(/^\r?\n\r?\n/, "");
        const data = frame.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trim()).join("\n");
        if (data) await onData(data);
      }
      if (done) break;
    }
    if (buffer.trim()) {
      const data = buffer.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trim()).join("\n");
      if (data) await onData(data);
    }
  } finally { try { await reader.cancel(); } catch {} }
}

async function fetchWithTimeout(url, init, timeoutMs) {
  const timeoutController = new AbortController();
  const sourceSignal = init.signal;
  const onAbort = () => timeoutController.abort(sourceSignal?.reason);
  if (sourceSignal?.aborted) onAbort(); else sourceSignal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => timeoutController.abort(Object.assign(new Error("Provider timeout"), { name: "AbortError" })), timeoutMs);
  try { return await fetch(url, { ...init, signal: timeoutController.signal }); }
  finally { clearTimeout(timer); sourceSignal?.removeEventListener("abort", onAbort); }
}

async function openAIRequest(meta, messages, maxOutputTokens, signal, timeoutMs) {
  return fetchWithTimeout(`${(process.env.AI_OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "")}/chat/completions`, {
    method: "POST", signal, headers: { Authorization: `Bearer ${process.env.AI_OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: meta.providerModelId, messages, max_tokens: maxOutputTokens || meta.maxOutputTokens, stream: true, stream_options: { include_usage: true } })
  }, timeoutMs);
}
async function anthropicRequest(meta, messages, maxOutputTokens, signal, timeoutMs) {
  const system = messages.filter(m => m.role === "system").map(m => m.content).join("\n\n");
  const turns = messages.filter(m => m.role !== "system").map(m => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content }));
  return fetchWithTimeout(`${(process.env.AI_ANTHROPIC_BASE_URL || "https://api.anthropic.com").replace(/\/$/, "")}/v1/messages`, {
    method: "POST", signal, headers: { "x-api-key": process.env.AI_ANTHROPIC_API_KEY, "anthropic-version": process.env.AI_ANTHROPIC_VERSION || "2023-06-01", "Content-Type": "application/json" },
    body: JSON.stringify({ model: meta.providerModelId, max_tokens: maxOutputTokens || meta.maxOutputTokens, ...(system ? { system } : {}), messages: turns, stream: true })
  }, timeoutMs);
}
async function geminiRequest(meta, messages, maxOutputTokens, signal, timeoutMs) {
  const system = messages.filter(m => m.role === "system").map(m => m.content).join("\n\n");
  const contents = messages.filter(m => m.role !== "system").map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
  const base = (process.env.AI_GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta").replace(/\/$/, "");
  return fetchWithTimeout(`${base}/models/${encodeURIComponent(meta.providerModelId)}:streamGenerateContent?alt=sse`, {
    method: "POST", signal, headers: { "x-goog-api-key": process.env.AI_GEMINI_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ contents, ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}), generationConfig: { maxOutputTokens: maxOutputTokens || meta.maxOutputTokens } })
  }, timeoutMs);
}

function adapter(provider) {
  return {
    async generate({ model, messages, signal, onChunk, maxOutputTokens }) {
      const meta = modelCatalogue().find(item => item.id === model && item.available && item.provider === provider);
      if (!meta) throw Object.assign(new Error("Requested AI model is unavailable."), { code: "MODEL_UNAVAILABLE", provider });
      const timeoutMs = Number(process.env.AI_PROVIDER_TIMEOUT_MS || 60000);
      const controller = new AbortController();
      const abort = () => controller.abort(signal?.reason);
      if (signal?.aborted) abort(); else signal?.addEventListener("abort", abort, { once: true });
      const timeout = setTimeout(() => controller.abort(Object.assign(new Error("Provider timeout"), { name: "AbortError" })), timeoutMs);
      let text = "", usage = {}, emitted = false;
      const chunk = async value => { text += value; emitted = true; await onChunk?.(value); };
      try {
        let response;
        if (provider === "openai-compatible") response = await openAIRequest(meta, messages, maxOutputTokens, controller.signal, timeoutMs);
        else if (provider === "anthropic") response = await anthropicRequest(meta, messages, maxOutputTokens, controller.signal, timeoutMs);
        else response = await geminiRequest(meta, messages, maxOutputTokens, controller.signal, timeoutMs);
        if (!response.ok) throw Object.assign(new Error(`${provider} request failed.`), { code: "PROVIDER_ERROR", status: response.status, retryable: response.status >= 500 || response.status === 429 });
        await parseSSE(response, async data => {
          if (data === "[DONE]") return;
          let packet; try { packet = JSON.parse(data); } catch { return; }
          if (packet.error || packet.type === "error") throw Object.assign(new Error(`${provider} stream failed.`), { code: "PROVIDER_ERROR", retryable: false });
          if (provider === "openai-compatible") {
            const delta = packet.choices?.[0]?.delta?.content;
            if (typeof delta === "string") await chunk(delta);
            if (packet.usage) usage = { inputTokens: Number(packet.usage.prompt_tokens || 0), outputTokens: Number(packet.usage.completion_tokens || 0) };
          } else if (provider === "anthropic") {
            if (packet.type === "content_block_delta" && packet.delta?.type === "text_delta") await chunk(packet.delta.text);
            if (packet.type === "message_start") usage.inputTokens = Number(packet.message?.usage?.input_tokens || 0);
            if (packet.type === "message_delta") usage.outputTokens = Number(packet.usage?.output_tokens || 0);
          } else {
            const delta = (packet.candidates || []).flatMap(c => c.content?.parts || []).map(part => part.text || "").join("");
            if (delta) await chunk(delta);
            if (packet.usageMetadata) usage = { inputTokens: Number(packet.usageMetadata.promptTokenCount || 0), outputTokens: Number(packet.usageMetadata.candidatesTokenCount || 0) };
          }
        }, controller.signal);
        return { text, content: text, provider, model: meta.id, ...usage, pricing: meta };
      } catch (error) {
        const normalized = normalizeError(error, provider);
        normalized.partialOutput = emitted;
        throw normalized;
      } finally { clearTimeout(timeout); signal?.removeEventListener("abort", abort); }
    },
    async healthCheck({ model }) {
      try { const result = await this.generate({ model, messages: [{ role: "user", content: "Reply OK" }], maxOutputTokens: 8 }); return { available: Boolean(result.text), provider }; }
      catch { return { available: false, provider }; }
    }
  };
}

const adapters = new Map([["openai-compatible", adapter("openai-compatible")], ["anthropic", adapter("anthropic")], ["gemini", adapter("gemini")]]);
function providers() { return [...adapters.keys()].map(id => ({ id, available: modelCatalogue().some(model => model.provider === id && model.available) })); }
function models() { return modelCatalogue().filter(model => model.available); }
function resolveModel(modelId) { return modelCatalogue().find(model => model.id === modelId && model.available); }
function selectModel(requestedModel, { requiredCapabilities = ["text"] } = {}) {
  const catalogue = modelCatalogue().filter(item => item.available && requiredCapabilities.every(capability => item.capabilities.includes(capability)));
  if (requestedModel) {
    const selected = catalogue.find(item => item.id === requestedModel);
    if (!selected) throw Object.assign(new Error("Selected model is unavailable."), { code: "MODEL_UNAVAILABLE" });
    return selected;
  }
  const selected = catalogue.find(item => item.isDefault);
  if (!selected) throw Object.assign(new Error("No AI model is currently configured."), { code: "PROVIDER_UNAVAILABLE" });
  return selected;
}
async function generate({ model, messages, signal, onChunk, maxOutputTokens, fallback, allowedModelIds }) {
  const allowed = Array.isArray(allowedModelIds) ? new Set(allowedModelIds) : null;
  const candidatesCatalogue = () => modelCatalogue().filter(item => item.available && (!allowed || allowed.has(item.id)));
  const selected = model ? selectModel(model) : (() => {
    const catalogue = candidatesCatalogue();
    const selectedDefault = catalogue.find(item => item.isDefault);
    if (!selectedDefault) throw Object.assign(new Error("No AI model is currently configured."), { code: "PROVIDER_UNAVAILABLE" });
    return selectedDefault;
  })();
  if (allowed && !allowed.has(selected.id)) throw Object.assign(new Error("Selected model is unavailable."), { code: "MODEL_UNAVAILABLE" });
  const fallbackEnabled = fallback === undefined ? (adminConfiguration.fallbackEnabled || process.env.AI_FALLBACK_ENABLED === "true") : fallback;
  const configuredFallbacks = fallbackEnabled ? (adminConfiguration.fallbackModels.length ? adminConfiguration.fallbackModels : String(process.env.AI_FALLBACK_MODELS || "").split(",").map(s => s.trim()).filter(Boolean)).map(id => candidatesCatalogue().find(item => item.id === id)).filter(Boolean) : [];
  const candidates = [selected, ...configuredFallbacks.filter(item => item.id !== selected.id)];
  let lastError;
  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    try {
      const response = await adapters.get(candidate.provider).generate({ model: candidate.id, messages, signal, onChunk, maxOutputTokens });
      return { ...response, requestedModel: selected.id, fallbackUsed: i > 0 };
    } catch (error) {
      lastError = error;
      if (i === 0 && fallbackEnabled && error.code === "PROVIDER_ERROR" && error.retryable && !error.partialOutput) continue;
      throw error;
    }
  }
  throw lastError || Object.assign(new Error("No provider is available."), { code: "PROVIDER_UNAVAILABLE" });
}

module.exports = { DIVISIONS, divisionPolicies, models, providers, selectModel, resolveModel, generate, stream: generate, adapters, parseSSE, applyAdminConfiguration, getAdminConfiguration: () => ({ providers: { ...adminConfiguration.providers }, models: adminConfiguration.models.map(model => ({ ...model })), defaultModel: adminConfiguration.defaultModel, fallbackEnabled: adminConfiguration.fallbackEnabled, fallbackModels: [...adminConfiguration.fallbackModels] }), _test: { modelCatalogue, openAIRequest, anthropicRequest, geminiRequest } };