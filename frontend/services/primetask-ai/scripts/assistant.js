import { api } from "./api-client.js";
export function bindComposer(shell, conversationId, onConversation) {
  const form = shell.querySelector("#ai-composer");
  if (!form) return;
  const prompt = form.querySelector("#ai-prompt");
  const status = shell.querySelector("#ai-chat-status");
  let activeController = null;
  const stop = shell.querySelector("#ai-stop");
  stop?.addEventListener("click", () => activeController?.abort());
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const content = prompt.value.trim();
    if (!content || !conversationId) return;
    const send = form.querySelector('[type="submit"]');
    send.disabled = true;
    activeController = new AbortController();
    if (stop) stop.hidden = false;
    const requestId = crypto.randomUUID();
    const transcript = shell.querySelector("#ai-messages");
    const userNode = document.createElement("div"); userNode.className = "ai-message user"; userNode.textContent = content; transcript.append(userNode);
    const assistantNode = document.createElement("div"); assistantNode.className = "ai-message"; transcript.append(assistantNode);
    let completed = false;
    status.textContent = "Connecting to provider…";
    try {
      await api.streamMessage(conversationId, { content, model: shell.querySelector("#ai-model")?.value || undefined, requestId }, {
        signal: activeController.signal,
        onEvent(event, payload) {
          if (event === "started") status.textContent = `Generating with ${payload.provider} · ${payload.model}…`;
          if (event === "chunk") { assistantNode.textContent += payload.text || ""; transcript.scrollTop = transcript.scrollHeight; }
          if (event === "usage") status.textContent = `${payload.provider} · ${payload.model}${payload.fallbackUsed ? ` (fallback from ${payload.requestedModel})` : ""} · ${payload.inputTokens || 0} input / ${payload.outputTokens || 0} output tokens`;
          if (event === "complete") { completed = true; status.dataset.requestId = requestId; }
          if (event === "error") { assistantNode.remove(); status.textContent = `${payload.message || "AI generation failed."} You can retry.`; }
        }
      });
      if (!completed && !activeController.signal.aborted) throw new Error("The provider stream ended without a completion event. Retry this message.");
      prompt.value = "";
    } catch (error) {
      if (error.name === "AbortError") status.textContent = "Generation stopped. The incomplete response was not marked complete.";
      else status.textContent = `${error.message} You can retry.`;
      if (!assistantNode.textContent) assistantNode.remove();
    }
    finally { send.disabled = false; if (stop) stop.hidden = true; activeController = null; if (completed) onConversation(conversationId); }
  });
  prompt.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); form.requestSubmit(); }
  });
}