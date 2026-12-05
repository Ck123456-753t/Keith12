import { api } from "./api-client.js";
const KEY = "ptw-ai-theme";
export function initialTheme() { const saved = localStorage.getItem(KEY); return saved === "night" || saved === "daylight" ? saved : matchMedia("(prefers-color-scheme: dark)").matches ? "night" : "daylight"; }
export async function toggleTheme(current, button) {
  const next = current === "night" ? "daylight" : "night";
  document.querySelector(".ai-shell")?.setAttribute("data-ai-theme", next);
  localStorage.setItem(KEY, next);
  button.textContent = next === "night" ? "☀ Daylight" : "☾ Night";
  try { await api.savePreferences({ theme: next }); } catch { /* Local preference remains; server sync will retry on a later session. */ }
  return next;
}