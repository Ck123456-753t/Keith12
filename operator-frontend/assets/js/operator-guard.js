"use strict";

(() => {
  const allowedRoles = document.documentElement.dataset.operatorRoles
    ?.split(",")
    .map(role => role.trim().toLowerCase())
    .filter(Boolean) || ["admin", "founder"];

  document.documentElement.classList.add("operator-auth-pending");

  const style = document.createElement("style");
  style.textContent = `
    .operator-auth-pending body { visibility: hidden; }
    #ptw-auth-unavailable {
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      display: grid;
      place-items: center;
      padding: 24px;
      background: #07111f;
      color: #eff6ff;
      font: 15px/1.6 system-ui, sans-serif;
      text-align: center;
    }
    #ptw-auth-unavailable > div { max-width: 420px; }
    #ptw-auth-unavailable h2 { margin: 0 0 12px; }
    #ptw-auth-unavailable p { color: #a9bdd5; }
    #ptw-auth-unavailable button {
      margin-top: 12px;
      padding: 12px 24px;
      border: 0;
      border-radius: 9px;
      background: #287de0;
      color: white;
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }
  `;
  document.head.appendChild(style);

  const localHost = ["localhost", "127.0.0.1", "::1"].includes(
    window.location.hostname
  );

  const operatorLoginPath = localHost ? "/heha.html" : "/heha";

  function redirectToOperatorLogin() {
    document.documentElement.classList.add("operator-auth-pending");
    window.location.replace(operatorLoginPath);
  }

  const authMeUrl = window.PTW_AUTH_API_ME;

  function showUnavailable(message) {
    document.documentElement.classList.remove("operator-auth-pending");

    let panel = document.getElementById("ptw-auth-unavailable");

    if (!panel) {
      panel = document.createElement("div");
      panel.id = "ptw-auth-unavailable";
      panel.setAttribute("role", "alert");

      const content = document.createElement("div");
      const heading = document.createElement("h2");
      heading.textContent = "Authentication temporarily unavailable";

      const description = document.createElement("p");
      description.id = "ptw-auth-error-message";

      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = "Retry verification";
      retry.addEventListener("click", () => {
        panel.remove();
        document.documentElement.classList.add("operator-auth-pending");
        verifyOperatorSession();
      });

      content.append(heading, description, retry);
      panel.appendChild(content);
      document.body.appendChild(panel);
    }

    document.getElementById("ptw-auth-error-message").textContent =
      message || "The authentication service could not be reached. Your session has not been deliberately signed out.";
  }

  async function verifyOperatorSession() {
    if (!authMeUrl) {
      console.error("Operator authentication API URL is not configured.");
      showUnavailable("The authentication API URL is missing. Please retry after the portal configuration is restored.");
      return;
    }

    try {
      const response = await fetch(authMeUrl, {
        credentials: "include",
        headers: { Accept: "application/json" },
        cache: "no-store"
      });

      const payload = await response.json().catch(() => null);

      if (response.status === 401 || response.status === 403) {
        console.warn("Operator authentication rejected:", {
          status: response.status,
          code: payload?.code || null,
          message: payload?.message || null
        });
        redirectToOperatorLogin();
        return;
      }

      if (!response.ok) {
        console.error("Operator authentication service error:", {
          status: response.status,
          code: payload?.code || null,
          message: payload?.message || null
        });

        showUnavailable(
          payload?.message ||
          `Authentication verification failed with HTTP ${response.status}. Your session has not been deliberately signed out.`
        );
        return;
      }

      if (!payload?.success || !payload?.user?.role) {
        console.error("Invalid operator authentication response.");
        showUnavailable("The server returned an invalid authentication response. Please retry.");
        return;
      }

      const role = String(payload.user.role).toLowerCase();

      if (!allowedRoles.includes(role)) {
        console.warn("Operator portal access rejected for role:", role);
        redirectToOperatorLogin();
        return;
      }

      document.documentElement.dataset.operatorRole = role;
      document.documentElement.classList.remove("operator-auth-pending");
    } catch (error) {
      console.error("Operator authentication request failed:", error);
      showUnavailable("Unable to contact the authentication service. Check your connection and retry verification.");
    }
  }

  verifyOperatorSession();
})();
