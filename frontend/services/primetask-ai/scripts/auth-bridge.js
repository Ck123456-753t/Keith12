/** Workspace session bridge. Identity comes only from the authenticated backend, never URL/browser-supplied IDs. */
export async function getWorkspaceIdentity() {
  const endpoint = window.PTW_AUTH_API_ME;
  if (typeof endpoint !== "string" || !endpoint) throw new Error("Workspace authentication is not configured.");
  const response = await fetch(endpoint, { credentials: "include", headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(response.status === 401 ? "Your Workspace session has expired. Sign in to continue." : "Workspace session could not be verified.");
  const result = await response.json();
  if (!result?.user || typeof result.user !== "object") throw new Error("Workspace session could not be verified.");
  return result.user;
}