import { DIVISIONS } from "./config.js";
import { sidebar } from "./sidebar.js";
import { api } from "./api-client.js";
import { visibleConversations } from "./history.js";
import { expiryLabel } from "./retention.js";

const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const divisionById = id => DIVISIONS.find(item => item[0] === id);
function errorBox(error) { return `<p class="ai-status ai-error" role="status">${esc(error.message || error)}</p>`; }
function home() {
  return `<div class="ai-view"><section class="ai-hero"><span class="ai-kicker">PrimeTask intelligence workspace</span><h1>Think beyond limits. Create with intelligence.</h1><p>One workspace. Multiple AI capabilities. Your ideas, accelerated.</p><div class="ai-actions"><button class="ai-icon-button ai-primary" data-ai-action="new">＋ New conversation</button><button class="ai-icon-button" data-ai-page="recent">Continue recent conversation</button></div></section><h2 class="ai-section-title">Explore the workspace</h2><div class="ai-grid">${DIVISIONS.map(([id,title,desc,icon])=>`<button class="ai-card" data-ai-page="${id}"><span aria-hidden="true">${icon}</span><strong>${title}</strong><p>${desc}</p></button>`).join("")}</div><h2 class="ai-section-title">Recent projects</h2><p class="ai-status">Projects will appear here when the authenticated AI service is connected.</p></div>`;
}
function divisionView(id) {
  const item = divisionById(id);
  if (!item) return `<div class="ai-view"><h1>${esc(id)}</h1><p class="ai-status">This workspace view is prepared for backend integration. No AI output or project data is fabricated.</p></div>`;
  const [key,title,description,icon] = item;
  const details = {
    studio: ["Document creation", "Writing workspace", "Presentation workspace", "Content creation"], research: ["Research query", "Source presentation", "Research results", "Research history"], learn: ["Study workspace", "Study plans", "Learning sessions", "Quiz interface"], work: ["Tasks", "Projects", "Productivity workspace"], business: ["Business planning", "Business analysis", "Business operations"], code: ["Code assistant", "Code editor", "Code explanation"], creative: ["Image generation", "Visual creation controls", "Generated asset gallery"], career: ["CV workspace", "Interview preparation", "Career planning"], files: ["File library", "Upload interface", "File search", "File details"], automations: ["Automation dashboard", "Workflow listing", "Workflow creation"]
  }[key] || [];
  return `<div class="ai-view"><span class="ai-kicker">${icon} Division workspace</span><h1>${esc(title)}</h1><p>${esc(description)}</p><p class="ai-status">Frontend interface prepared. AI processing, persisted data and generated assets require the later authenticated backend integration.</p><div class="ai-grid">${details.map(text=>`<section class="ai-card"><strong>${esc(text)}</strong><p>Ready for a connected PrimeTask AI service.</p></section>`).join("")}</div>${key==="files"?'<label class="ai-file-label">＋ Choose file <input type="file" aria-label="Choose file to upload"></label>':""}</div>`;
}
async function historyView(search = "", mode = "history") {
  try {
    const payload = await api.listConversations();
    let rows = visibleConversations(payload);
    if (mode === "saved") rows = rows.filter(row => row.saved === true);
    if (mode === "recent") rows = rows.sort((a,b) => Date.parse(b.lastActivityAt || 0) - Date.parse(a.lastActivityAt || 0).valueOf()).slice(0, 10);
    if (search) rows = rows.filter(row => String(row.title || "").toLowerCase().includes(search.toLowerCase()));
    const heading = mode === "saved" ? "Saved conversations" : mode === "recent" ? "Recent conversations" : "Chat history";
    return `<div class="ai-view"><span class="ai-kicker">Private to your Workspace account</span><h1>${heading}</h1><p class="ai-notice">Your conversations are automatically deleted after 3 days of inactivity.</p><label class="sr-only" for="ai-history-search">Search conversation history</label><input id="ai-history-search" class="ai-search" placeholder="Search conversation history" value="${esc(search)}"><div class="ai-grid">${rows.length ? rows.map(row=>`<article class="ai-card"><button class="ai-card-open" data-ai-conversation="${esc(row.id)}"><strong>${esc(row.title || "Untitled conversation")}</strong><p>${esc(row.selectedDivision || "AI Assistant")} · ${esc(row.lastActivityAt ? new Date(row.lastActivityAt).toLocaleString() : "Activity time unavailable")}</p><p>${esc(expiryLabel(row.expiresAt))}</p></button><div class="ai-actions"><button class="ai-icon-button" data-ai-conversation-rename="${esc(row.id)}" data-ai-title="${esc(row.title || "Untitled conversation")}">Rename</button><button class="ai-icon-button" data-ai-conversation-delete="${esc(row.id)}">Delete</button></div></article>`).join("") : '<p class="ai-status">No active conversations were returned by the server.</p>'}</div></div>`;
  } catch (error) { return `<div class="ai-view"><h1>Chat history</h1><p class="ai-notice">Your conversations are automatically deleted after 3 days of inactivity.</p>${errorBox(error)}</div>`; }
}
async function chatView(id) {
  try {
    const result = await api.getConversation(id);
    const conversation = result.conversation || result;
    if (conversation.expiresAt && Date.parse(conversation.expiresAt) <= Date.now()) return `<div class="ai-view"><h1>Conversation expired</h1><p class="ai-status">This conversation has expired. The server must remove expired records; it is not restored by this interface.</p></div>`;
    const messages = Array.isArray(conversation.messages) ? conversation.messages : [];
    const catalog = await api.models().catch(() => ({ models: [] }));
    const available = catalog.models || [];
    const selected = conversation.model || available.find(model => model.isDefault)?.id || "";
    return `<div class="ai-chat-layout"><section class="ai-chat"><div class="ai-header"><strong>${esc(conversation.title || "Conversation")}</strong><label>Model <select id="ai-model" aria-label="Select AI model">${available.length ? available.map(model=>`<option value="${esc(model.id)}" ${model.id===selected?"selected":""}>${esc(model.displayName || model.id)} — ${esc(model.provider)}</option>`).join("") : '<option value="">No configured model</option>'}</select></label><button class="ai-icon-button" data-ai-action="new">＋ New</button></div><div class="ai-retention">Your conversations are automatically deleted after 3 days of inactivity. ${esc(expiryLabel(conversation.expiresAt))}</div><div class="ai-messages" id="ai-messages">${messages.length?messages.map(message=>`<div class="ai-message ${message.role==="user"?"user":""}">${esc(message.content)}${message.role==="assistant"?`<small>${esc(message.provider||"")} · ${esc(message.model||"")}</small>`:""}</div>`).join(""):'<p class="ai-status">Start a conversation. Responses require a configured provider; no responses are simulated.</p>'}</div><form class="ai-composer" id="ai-composer"><label class="ai-file-label" aria-label="Attach a file">＋<input id="ai-attachment" type="file" aria-label="Attach a file"></label><textarea id="ai-prompt" aria-label="Message PrimeTask AI" placeholder="Write a message…" required></textarea><button class="ai-icon-button ai-primary" type="submit">Send</button><button class="ai-icon-button" id="ai-stop" type="button" hidden>Stop</button></form><div id="ai-chat-status" class="ai-retention" role="status"></div></section><aside class="ai-history" aria-label="Conversation history"><button class="ai-icon-button" data-ai-page="history">Chat history</button><p class="ai-retention">Each conversation is fetched by ID; ownership must be enforced by the server.</p></aside></div>`;
  } catch (error) { return `<div class="ai-view"><h1>Conversation</h1>${errorBox(error)}</div>`; }
}
export async function renderPage(page, conversationId, search = "") {
  if (page === "assistant" && conversationId) return chatView(conversationId);
  if (page === "assistant") return `<div class="ai-view"><section class="ai-hero"><span class="ai-kicker">AI Assistant · Frontend ready</span><h1>What would you like to work on?</h1><p>Your Workspace session is reused. Conversations remain private on the server.</p><div class="ai-actions"><button class="ai-icon-button ai-primary" data-ai-action="new">＋ New conversation</button><button class="ai-icon-button" data-ai-page="history">Open history</button></div><p class="ai-status">Connect the AI conversation API to create chats and receive responses. Nothing is fabricated or saved in this browser.</p></section></div>`;
  if (page === "home") return home();
  if (["history","recent","saved"].includes(page)) return historyView(search,page);
  if (page === "projects") { try { const result=await api.projects(); const rows=result.projects||[]; return `<div class="ai-view"><h1>Projects</h1><div class="ai-grid">${rows.length?rows.map(row=>`<section class="ai-card"><strong>${esc(row.name||row.title)}</strong><p>${esc(row.updatedAt||"")}</p></section>`).join(""):'<p class="ai-status">No projects returned by the server.</p>'}</div></div>`; } catch(error) { return `<div class="ai-view"><h1>Projects</h1>${errorBox(error)}</div>`; } }
  if (page === "settings") return `<div class="ai-view"><h1>AI Settings</h1><p class="ai-status">Theme preference is available. Model preferences require the AI backend.</p><label>Model selection <select disabled><option>Model catalog awaits backend integration</option></select></label></div>`;
  if (page === "privacy") return `<div class="ai-view"><h1>Usage and Privacy</h1><p class="ai-notice">Your conversations are automatically deleted after 3 days of inactivity.</p><p class="ai-status">Usage and deletion status are authoritative only when provided by the authenticated server. No usage figures are invented.</p></div>`;
  return divisionView(page);
}
export { sidebar };