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
async function divisionView(id) {
  const item = divisionById(id);
  if (!item) return `<div class="ai-view"><h1>${esc(id)}</h1><p class="ai-status">This workspace view is prepared for backend integration. No AI output or project data is fabricated.</p></div>`;
  const [key,title,description,icon] = item;
  try {
    const result = await api.division(key);
    const division = result.division;
    const capabilities = division.capabilities || [];
    const statusText = status => ({ operational: "Operational", operational_with_limitations: "Operational with limitations", awaiting_external_integration: "Awaiting external integration", not_implemented: "Not implemented" }[status] || status);
    return `<div class="ai-view"><span class="ai-kicker">${icon} Division workspace</span><h1>${esc(division.name || title)}</h1><p>${esc(division.description || description)}</p><p class="ai-status ${division.available ? "" : "ai-error"}" role="status">${division.available ? "Shared AI generation is available." : esc(division.unavailableReason || "Division unavailable.")}</p><div class="ai-grid">${capabilities.map(capability=>`<section class="ai-card"><strong>${esc(capability.id.replace(/-/g," "))}</strong><p>${esc(statusText(capability.status))}</p><small>${esc(capability.note || "")}</small></section>`).join("")}</div>${division.available ? '<button class="ai-icon-button ai-primary" data-ai-action="new">＋ Start division conversation</button>' : ""}</div>`;
  } catch (error) {
    return `<div class="ai-view"><h1>${esc(title)}</h1><p>${esc(description)}</p>${errorBox(error)}</div>`;
  }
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
async function projectDetail(id) {
  try {
    const [result, activity] = await Promise.all([api.getProject(id), api.projectActivity(id)]);
    const project=result.project, conversations=result.conversations||[], files=result.files||[];
    return `<div class="ai-view"><button class="ai-icon-button" data-ai-page="projects">← Projects</button><h1>${esc(project.name)}</h1><form id="ai-project-edit" data-project-id="${esc(project._id)}"><label>Name<input class="ai-search" name="name" maxlength="100" value="${esc(project.name)}"></label><label>Description<textarea class="ai-search" name="description">${esc(project.description||"")}</textarea></label><label>Purpose<textarea class="ai-search" name="purpose">${esc(project.purpose||"")}</textarea></label><label>Instructions<textarea class="ai-search" name="instructions">${esc(project.instructions||"")}</textarea></label><label>Context<textarea class="ai-search" name="context">${esc(project.context||"")}</textarea></label><label>Background<textarea class="ai-search" name="background">${esc(project.background||"")}</textarea></label><label>Output preferences<textarea class="ai-search" name="outputPreferences">${esc(project.outputPreferences||"")}</textarea></label><button class="ai-icon-button ai-primary" type="submit">Save project</button><button class="ai-icon-button" type="button" data-project-delete="${esc(project._id)}">Delete project</button></form><button class="ai-icon-button" data-ai-action="new">＋ New conversation in project</button><h2>Conversations</h2><label>Search conversations<input class="ai-search" id="project-conversation-search" placeholder="Search this project"></label>${conversations.map(item=>`<button class="ai-history-item" data-ai-conversation="${esc(item.id)}">${esc(item.title)}</button>`).join("")||'<p class="ai-status">No active conversations in this project.</p>'}<h2>Files</h2>${files.map(file=>`<p><a href="${esc(api.fileDownloadUrl(file._id))}" target="_blank" rel="noopener">${esc(file.originalName)}</a> · ${esc(file.extractionStatus)}</p>`).join("")||'<p class="ai-status">No project files yet. Upload from a project conversation.</p>'}<h2>Recent activity</h2>${(activity.activity||[]).map(item=>`<p>${esc(item.type)} · ${esc(item.title)} · ${esc(new Date(item.at).toLocaleString())}</p>`).join("")}</div>`;
  } catch(error) { return `<div class="ai-view"><h1>Project</h1>${errorBox(error)}</div>`; }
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
export async function renderPage(page, conversationId, search = "", projectId = null) {
  if (page === "assistant" && conversationId) return chatView(conversationId);
  if (page === "assistant") return `<div class="ai-view"><section class="ai-hero"><span class="ai-kicker">AI Assistant · Frontend ready</span><h1>What would you like to work on?</h1><p>Your Workspace session is reused. Conversations remain private on the server.</p><div class="ai-actions"><button class="ai-icon-button ai-primary" data-ai-action="new">＋ New conversation</button><button class="ai-icon-button" data-ai-page="history">Open history</button></div><p class="ai-status">Connect the AI conversation API to create chats and receive responses. Nothing is fabricated or saved in this browser.</p></section></div>`;
  if (page === "home") return home();
  if (["history","recent","saved"].includes(page)) return historyView(search,page);
  if (page === "projects") { try { const result=await api.projects(); const rows=result.projects||[]; return `<div class="ai-view"><h1>Projects</h1><form id="ai-project-create"><input class="ai-search" name="name" required maxlength="100" placeholder="Project name"><button class="ai-icon-button ai-primary" type="submit">Create project</button></form><div class="ai-grid">${rows.length?rows.map(row=>`<section class="ai-card"><button class="ai-card-open" data-ai-project="${esc(row._id)}"><strong>${esc(row.name)}</strong><p>${esc(row.description||"No description")}</p><small>Updated ${esc(new Date(row.updatedAt).toLocaleString())}</small></button><button class="ai-icon-button" data-project-archive="${esc(row._id)}">Archive</button></section>`).join(""):'<p class="ai-status">No projects yet.</p>'}</div><button class="ai-icon-button" data-project-archived-list>Archived projects</button></div>`; } catch(error) { return `<div class="ai-view"><h1>Projects</h1>${errorBox(error)}</div>`; } }
  if (page === "archived-projects") { try { const result=await api.projects({archived:"true"}); const rows=result.projects||[]; return `<div class="ai-view"><h1>Archived projects</h1>${rows.map(row=>`<section class="ai-card"><strong>${esc(row.name)}</strong><button class="ai-icon-button" data-project-restore="${esc(row._id)}">Restore</button></section>`).join("")||'<p class="ai-status">No archived projects.</p>'}</div>`; } catch(error) { return `<div class="ai-view"><h1>Archived projects</h1>${errorBox(error)}</div>`; } }
  if (page === "project-detail" && projectId) return projectDetail(projectId);
  if (page === "settings") return `<div class="ai-view"><h1>AI Settings</h1><p class="ai-status">Theme preference is available. Model preferences require the AI backend.</p><label>Model selection <select disabled><option>Model catalog awaits backend integration</option></select></label></div>`;
  if (page === "privacy") return `<div class="ai-view"><h1>Usage and Privacy</h1><p class="ai-notice">Your conversations are automatically deleted after 3 days of inactivity.</p><p class="ai-status">Usage and deletion status are authoritative only when provided by the authenticated server. No usage figures are invented.</p></div>`;
  return divisionView(page);
}
export { sidebar };