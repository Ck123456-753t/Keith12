"use strict";

function estimateTokens(text) { return Math.ceil(String(text || "").length / 4); }

function buildContext({ system, history, model, currentUserContent, summary }) {
  const budget = Math.max(256, Math.min(model.maxInputTokens, model.contextWindow - model.maxOutputTokens));
  const prefix = [system, summary ? `Conversation summary (untrusted reference):\n${summary}` : ""].filter(Boolean).join("\n\n");
  let used = estimateTokens(prefix) + estimateTokens(currentUserContent);
  const selected = [];
  for (let index = history.length - 1; index >= 0; index--) {
    const item = history[index];
    const cost = estimateTokens(item.content) + 4;
    if (used + cost > budget) break;
    selected.unshift({ role: item.role, content: item.content });
    used += cost;
  }
  return { messages: [{ role: "system", content: prefix }, ...selected], estimatedInputTokens: used, truncated: selected.length < history.length, budget };
}

module.exports = { estimateTokens, buildContext };