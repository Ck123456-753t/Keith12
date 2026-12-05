const root = () => {
  const base = window.PTW_API_BASE;
  if (typeof base !== "string" || !base.trim()) throw new Error("Workspace API is not configured.");
  return base.replace(/\/+$/, "");
};
export async function request(path, options = {}) {
  const response = await fetch(`${root()}${path}`, {
    ...options, credentials: "include",
    headers: { Accept: "application/json", ...(options.body && !(options.body instanceof FormData) ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || `Request unavailable (${response.status}).`);
  return payload;
}
export async function streamMessage(path, { body, signal, onEvent } = {}) {
  const response = await fetch(`${root()}${path}`, {
    method: "POST", credentials: "include", signal,
    headers: { Accept: "text/event-stream", "Content-Type": "application/json", "Idempotency-Key": body.requestId },
    body: JSON.stringify(body)
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const error = new Error(payload.message || `Request unavailable (${response.status}).`);
    error.code = payload.code || "REQUEST_FAILED";
    throw error;
  }
  if (!response.body) throw new Error("Streaming response is not available.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
    let split;
    while ((split = buffer.search(/\r?\n\r?\n/)) >= 0) {
      const frame = buffer.slice(0, split);
      buffer = buffer.slice(split).replace(/^\r?\n\r?\n/, "");
      const event = frame.match(/^event:\s*(.+)$/m)?.[1]?.trim() || "message";
      const data = frame.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trim()).join("\n");
      if (data) {
        let parsed;
        try { parsed = JSON.parse(data); } catch { parsed = { text: data }; }
        onEvent?.(event, parsed);
      }
    }
    if (done) break;
  }
}
export const api = {
  listConversations: () => request("/ai/conversations"),
  divisions: () => request("/v1/ai/divisions"),
  division: id => request(`/v1/ai/divisions/${encodeURIComponent(id)}`),
  divisionCapabilities: id => request(`/v1/ai/divisions/${encodeURIComponent(id)}/capabilities`),
  divisionTools: id => request(`/v1/ai/divisions/${encodeURIComponent(id)}/tools`),
  createDivisionConversation: (id, data = {}) => request(`/v1/ai/divisions/${encodeURIComponent(id)}/conversations`, { method: "POST", body: JSON.stringify(data) }),
  createConversation: data => request("/ai/conversations", { method: "POST", body: JSON.stringify(data) }),
  getConversation: id => request(`/ai/conversations/${encodeURIComponent(id)}`),
  updateConversation: (id, data) => request(`/ai/conversations/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteConversation: id => request(`/ai/conversations/${encodeURIComponent(id)}`, { method: "DELETE" }),
  renameConversation: (id, title) => request(`/ai/conversations/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ title }) }),
  sendMessage: (id, content, model) => request(`/ai/conversations/${encodeURIComponent(id)}/messages`, { method: "POST", body: JSON.stringify({ content, model }) }),
  streamMessage: (id, body, options) => streamMessage(`/ai/conversations/${encodeURIComponent(id)}/messages/stream`, { ...options, body }),
  models: () => request("/ai/models"),
  preferences: () => request("/ai/preferences"),
  savePreferences: data => request("/ai/preferences", { method: "PATCH", body: JSON.stringify(data) }),
  projects: options => request(`/ai/projects${options ? `?${new URLSearchParams(options)}` : ""}`),
  createProject: data => request("/ai/projects", { method: "POST", body: JSON.stringify(data) }),
  getProject: id => request(`/ai/projects/${encodeURIComponent(id)}`),
  updateProject: (id, data) => request(`/ai/projects/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteProject: id => request(`/ai/projects/${encodeURIComponent(id)}`, { method: "DELETE" }),
  projectConversations: (id, q = "") => request(`/ai/projects/${encodeURIComponent(id)}/conversations${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  projectActivity: id => request(`/ai/projects/${encodeURIComponent(id)}/activity`),
  projectFiles: id => request(`/ai/files?projectId=${encodeURIComponent(id)}`),
  filePreview: id => request(`/ai/files/${encodeURIComponent(id)}/preview`),
  uploadFiles: (conversationId, files, projectId) => { const body = new FormData(); for (const file of files) body.append("files", file); if (projectId) body.append("projectId", projectId); return request(`/ai/conversations/${encodeURIComponent(conversationId)}/attachments`, { method: "POST", body }); },
  fileDownloadUrl: id => `${root()}/ai/files/${encodeURIComponent(id)}`,
  deleteFile: id => request(`/ai/files/${encodeURIComponent(id)}`, { method: "DELETE" }),
  usage: () => request("/ai/usage")
};