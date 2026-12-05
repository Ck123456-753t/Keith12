import { DIVISIONS } from "./config.js";
import { renderPage, sidebar } from "./navigation.js";
import { getWorkspaceIdentity } from "./auth-bridge.js";
import { bindComposer } from "./assistant.js";
import { initialTheme, toggleTheme } from "./theme.js";
import { api } from "./api-client.js";

const root = document.querySelector("#ai-root");
const state = { page: "home", conversationId: null, projectId: null, theme: initialTheme(), identity: null, historyReturn: "home" };
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));

async function render() {
  if (!state.identity) return;
  root.innerHTML = `<div class="ai-shell" data-ai-theme="${state.theme}" data-drawer="closed" data-collapsed="false"><button class="ai-scrim" data-ai-action="drawer-close" aria-label="Close navigation drawer"></button>${sidebar(state.page)}<main class="ai-main"><header class="ai-header"><div class="ai-header-actions"><button class="ai-icon-button ai-mobile-toggle" data-ai-action="drawer" aria-label="Open AI navigation" aria-expanded="false">☰</button><button class="ai-icon-button ai-collapse-toggle" data-ai-action="collapse" aria-label="Collapse sidebar" aria-expanded="true">⇤</button><button class="ai-icon-button" data-ai-page="home">⌂ Home</button><span class="ai-kicker">${esc(state.identity.name || state.identity.firstName || "Workspace member")}</span></div><div class="ai-header-actions"><button class="ai-icon-button" id="ai-theme-toggle" aria-label="Switch color theme">${state.theme === "night" ? "☀ Daylight" : "☾ Night"}</button><button class="ai-close" data-ai-action="close">Return to Workspace ✕</button></div></header><div id="ai-content"><p class="ai-view ai-status" role="status">Loading workspace…</p></div></main></div>`;
  const content = root.querySelector("#ai-content");
  content.innerHTML = await renderPage(state.page, state.conversationId, "", state.projectId);
  if (state.page === "assistant" && state.conversationId) bindComposer(root, state.conversationId, id => { state.conversationId=id; render(); });
}

async function newConversation() {
  try {
    const division = state.page === "home" || state.page === "assistant" || state.page === "project-detail" ? "assistant" : state.page;
    const result = state.projectId ? await api.createDivisionConversation(division, { projectId: state.projectId }) : await api.createDivisionConversation(division);
    const conversation = result.conversation || result;
    if (!conversation.id) throw new Error("The server did not return a conversation ID.");
    state.page = "assistant"; state.conversationId = conversation.id; await render();
  } catch (error) {
    const content = root.querySelector("#ai-content");
    if (content) content.insertAdjacentHTML("afterbegin", `<p class="ai-status ai-error" role="alert">Conversation could not be created: ${esc(error.message)}</p>`);
  }
}

root.addEventListener("click", async event => {
  const control = event.target.closest("[data-ai-action],[data-ai-page],[data-ai-project],[data-project-archive],[data-project-archived-list],[data-project-restore],[data-project-delete],[data-ai-conversation],[data-ai-conversation-delete],[data-ai-conversation-rename]");
  if (!control) return;
  if (control.dataset.aiAction === "close") { window.dispatchEvent(new Event("primetask-ai:close")); return; }
  if (control.dataset.aiAction === "new") { await newConversation(); return; }
  if (control.dataset.aiAction === "drawer") { const shell=root.querySelector(".ai-shell"); shell.dataset.drawer="open"; control.setAttribute("aria-expanded","true"); return; }
  if (control.dataset.aiAction === "collapse") { const shell=root.querySelector(".ai-shell"); const collapsed=shell.dataset.collapsed!=="true"; shell.dataset.collapsed=String(collapsed); control.setAttribute("aria-expanded",String(!collapsed)); control.setAttribute("aria-label",collapsed?"Expand sidebar":"Collapse sidebar"); return; }
  if (control.dataset.aiAction === "drawer-close") { root.querySelector(".ai-shell").dataset.drawer="closed"; root.querySelector(".ai-mobile-toggle")?.setAttribute("aria-expanded","false"); return; }
  if (control.dataset.aiConversationDelete) {
    if (!window.confirm("Delete this conversation from your account?")) return;
    try { await api.deleteConversation(control.dataset.aiConversationDelete); await render(); }
    catch (error) { alert(`Conversation was not deleted: ${error.message}`); }
    return;
  }
  if (control.dataset.aiConversationRename) {
    const title=window.prompt("Conversation title",control.dataset.aiTitle || "");
    if (title === null || !title.trim()) return;
    try { await api.renameConversation(control.dataset.aiConversationRename,title.trim()); await render(); }
    catch (error) { alert(`Conversation was not renamed: ${error.message}`); }
    return;
  }
  if (control.dataset.aiProject) { state.projectId=control.dataset.aiProject; state.page="project-detail"; await render(); return; }
  if (control.dataset.projectArchive || control.dataset.projectArchivedList) { try { if(control.dataset.projectArchive) await api.updateProject(control.dataset.projectArchive,{archived:true}); else state.page="archived-projects"; await render(); } catch(error) { alert(error.message); } return; }
  if (control.dataset.projectRestore) { try { await api.updateProject(control.dataset.projectRestore,{archived:false}); state.page="projects"; await render(); } catch(error) { alert(error.message); } return; }
  if (control.dataset.projectDelete) { if(!confirm("Delete this project? Conversations will be detached, project-only files deleted, and temporary conversation files remain governed by retention.")) return; try { await api.deleteProject(control.dataset.projectDelete); state.projectId=null; state.page="projects"; await render(); } catch(error) { alert(error.message); } return; }
  if (control.dataset.aiPage) { state.page=control.dataset.aiPage; state.conversationId=null; if(state.page!=="project-detail") state.projectId=null; await render(); root.querySelector(".ai-shell").dataset.drawer="closed"; return; }
  if (control.dataset.aiConversation) { state.page="assistant"; state.conversationId=control.dataset.aiConversation; await render(); }
});
root.addEventListener("submit", async event => {
  if (event.target.id === "ai-project-create") {
    event.preventDefault(); const name = new FormData(event.target).get("name");
    try { await api.createProject({ name }); await render(); } catch(error) { alert(error.message); }
  }
  if (event.target.id === "ai-project-edit") {
    event.preventDefault(); const data=Object.fromEntries(new FormData(event.target));
    try { await api.updateProject(event.target.dataset.projectId,data); await render(); } catch(error) { alert(error.message); }
  }
});
root.addEventListener("click", async event => {
  if (event.target.id !== "ai-theme-toggle") return;
  state.theme = await toggleTheme(state.theme,event.target);
});
root.addEventListener("input", async event => {
  if (event.target.id === "project-conversation-search") {
    try {
      const { conversations=[] } = await api.projectConversations(state.projectId,event.target.value);
      const section=event.target.parentElement;
      section.querySelectorAll("[data-ai-conversation]").forEach(node=>node.remove());
      for(const item of conversations){const button=document.createElement("button");button.className="ai-history-item";button.dataset.aiConversation=item.id;button.textContent=item.title;section.append(button);}
    } catch(error) { console.error("Project conversation search failed",error); }
    return;
  }
  if (event.target.id !== "ai-history-search") return;
  const selectionStart=event.target.selectionStart;
  const query=event.target.value;
  const { renderPage } = await import("./navigation.js");
  root.querySelector("#ai-content").innerHTML=await renderPage(state.page,null,query);
  const search=root.querySelector("#ai-history-search"); if(search){search.focus();search.setSelectionRange(selectionStart,selectionStart);}
});
root.addEventListener("change", event => {
  if (event.target.id === "ai-attachment" && event.target.files?.[0]) {
    const status=root.querySelector("#ai-chat-status");
    if(status) status.textContent=`Uploading ${event.target.files[0].name}…`;
    api.uploadFiles(state.conversationId, Array.from(event.target.files), state.projectId).then(result=>{ if(status) status.textContent=`Uploaded ${result.files.length} file(s). Extraction status: ${result.files.map(file=>file.extractionStatus).join(", ")}.`; }).catch(error=>{ if(status) status.textContent=`Upload failed: ${error.message}`; });
  }
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") { const shell=root.querySelector(".ai-shell"); if(shell?.dataset.drawer==="open"){shell.dataset.drawer="closed";root.querySelector(".ai-mobile-toggle")?.setAttribute("aria-expanded","false");} }
});

try {
  state.identity = await getWorkspaceIdentity();
  try {
    const preferences = await api.preferences();
    const serverTheme = preferences.theme || preferences.preferences?.theme;
    if (serverTheme === "night" || serverTheme === "daylight") {
      state.theme = serverTheme;
      localStorage.setItem("ptw-ai-theme", serverTheme);
    }
  } catch { /* Theme still follows the local preference/system until user preferences are implemented server-side. */ }
  window.PrimeTaskAI = Object.freeze({ open: async () => { document.querySelector("#primetask-ai-overlay").dataset.open="true"; document.body.style.overflow="hidden"; await render(); }, navigate: async page => { state.page=DIVISIONS.some(item=>item[0]===page)?page:"home"; await render(); } });
  await render();
} catch (error) {
  root.innerHTML=`<section class="ai-view"><h1>PrimeTask AI</h1><p class="ai-status" role="alert">${esc(error.message)}</p><button class="ai-icon-button" onclick="window.dispatchEvent(new Event('primetask-ai:close'))">Return to Workspace</button></section>`;
}