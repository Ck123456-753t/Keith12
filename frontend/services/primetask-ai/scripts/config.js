export const DIVISIONS = [
  ["assistant", "AI Assistant", "A private space for conversations and ideas.", "✧"],
  ["studio", "AI Studio", "Writing, documents, presentations and content.", "▣"],
  ["research", "AI Research", "Explore a question and organize sources.", "⌕"],
  ["learn", "AI Learn", "Study plans, learning sessions and quizzes.", "▤"],
  ["work", "AI Work", "Tasks, projects and productivity planning.", "✓"],
  ["business", "AI Business", "Planning, analysis and operations.", "▥"],
  ["code", "AI Code", "Code workspace and explanation interface.", "⌘"],
  ["creative", "AI Creative", "Visual creation controls and asset gallery.", "✺"],
  ["career", "AI Career", "CV, interviews and career planning.", "↗"],
  ["files", "AI Files", "Private file library and search.", "▧"],
  ["automations", "AI Automations", "Automation and workflow workspace.", "⟳"]
];
export const API_EXPECTATIONS = Object.freeze({
  auth: "GET /auth/me (existing Workspace session cookie)",
  conversations: "GET/POST /ai/conversations; GET/PATCH/DELETE /ai/conversations/:id",
  messages: "GET/POST /ai/conversations/:id/messages (streaming response may use text/event-stream)",
  projects: "GET/POST /ai/projects; GET/PATCH/DELETE /ai/projects/:id",
  preferences: "GET/PATCH /ai/preferences (theme and model selection)",
  attachments: "POST /ai/conversations/:id/attachments (multipart/form-data)",
  usage: "GET /ai/usage",
  retention: "Server enforces expiresAt = lastActivityAt + 72 hours; expired records excluded and purged server-side."
});