"use strict";

(() => {
  const path = window.location.pathname;
  if (path !== "/dashboard" && !path.startsWith("/dashboard/")) return;
  if (window.PTWInstallPromptInitialized) return;
  window.PTWInstallPromptInitialized = true;

  if (document.getElementById("ptw-pwa-install")) return;

  const installed = () =>
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    window.navigator.standalone === true;

  const style = document.createElement("style");
  style.textContent = `
    #ptw-pwa-install {
      position: fixed;
      inset: 0;
      z-index: 999999;
      display: grid;
      place-items: center;
      padding: 20px;
      background: rgba(3, 8, 20, .88);
      backdrop-filter: blur(12px);
      font-family: inherit;
    }

    #ptw-pwa-install[hidden] { display: none !important; }

    .ptw-install-box {
      width: min(100%, 360px);
      padding: 30px 24px;
      border-radius: 20px;
      text-align: center;
      color: #f8fafc;
      background: #101827;
      border: 1px solid #263449;
      box-shadow: 0 24px 80px rgba(0,0,0,.45);
    }

    .ptw-install-icon {
      width: 48px;
      height: 48px;
      margin: 0 auto 17px;
      color: #60a5fa;
    }

    .ptw-install-brand {
      margin: 0 0 9px;
      font-size: 19px;
      font-weight: 800;
    }

    .ptw-install-heading {
      margin: 0 0 12px;
      color: #60a5fa;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 1.5px;
    }

    .ptw-install-message {
      margin: 0 0 9px;
      font-size: 16px;
      font-weight: 700;
    }

    .ptw-install-copy {
      margin: 0 0 23px;
      color: #aab6c7;
      font-size: 13px;
      line-height: 1.6;
    }

    .ptw-install-button {
      width: 100%;
      min-height: 46px;
      border: 0;
      border-radius: 10px;
      color: #fff;
      background: #2563eb;
      font-size: 14px;
      font-weight: 800;
      cursor: pointer;
    }

    .ptw-install-button:disabled {
      opacity: .65;
      cursor: wait;
    }

    .ptw-install-fallback {
      margin: 14px 0 0;
      color: #cbd5e1;
      font-size: 12px;
      line-height: 1.5;
    }

    @media (prefers-color-scheme: light) {
      .ptw-install-box {
        color: #111827;
        background: #fff;
        border-color: #e2e8f0;
      }
      .ptw-install-copy,
      .ptw-install-fallback { color: #64748b; }
    }
  `;
  document.head.appendChild(style);

  const card = document.createElement("section");
  card.id = "ptw-pwa-install";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.setAttribute("aria-labelledby", "ptw-install-brand");

  card.innerHTML = `
    <div class="ptw-install-box">
      <svg class="ptw-install-icon" viewBox="0 0 48 48"
           fill="none" stroke="currentColor" stroke-width="2.5"
           stroke-linecap="round" stroke-linejoin="round"
           aria-hidden="true">
        <rect x="10" y="3" width="28" height="42" rx="5"/>
        <path d="M19 9h10M21 38h6"/>
      </svg>

      <h2 class="ptw-install-brand" id="ptw-install-brand">
        PrimeTask Workspace
      </h2>

      <p class="ptw-install-heading">INSTALLATION REQUIRED</p>

      <p class="ptw-install-message">
        Kindly install to proceed
      </p>

      <p class="ptw-install-copy">
        Install PrimeTask Workspace on your device to continue.
      </p>

      <button class="ptw-install-button" type="button">
        Install Now
      </button>

      <p class="ptw-install-fallback" hidden></p>
    </div>
  `;

  document.body.appendChild(card);

  const button = card.querySelector(".ptw-install-button");
  const fallback = card.querySelector(".ptw-install-fallback");
  const app = document.querySelector(".app");

  let deferredPrompt = window.PTWDeferredInstallPrompt || null;
  const oldHtmlOverflow = document.documentElement.style.overflow;
  const oldBodyOverflow = document.body.style.overflow;

  function unlock() {
    card.hidden = true;
    if (app) app.inert = false;
    document.documentElement.style.overflow = oldHtmlOverflow;
    document.body.style.overflow = oldBodyOverflow;
  }

  function lock() {
    card.hidden = false;
    if (app) app.inert = true;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    button.focus();
  }

  function platformHelp() {
    const ua = navigator.userAgent;

    if (/iPhone|iPad|iPod/i.test(ua)) {
      return "Open Safari's Share menu and select Add to Home Screen.";
    }

    if (/Edg/i.test(ua)) {
      return "Open the browser menu and select Apps, then Install this site as an app.";
    }

    return "Open Chrome's menu and select Install app.";
  }

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    deferredPrompt = event;
    fallback.hidden = true;
  });

  window.addEventListener("ptw:pwa-install-ready", () => {
    deferredPrompt = window.PTWDeferredInstallPrompt || deferredPrompt;
    window.PTWDeferredInstallPrompt = null;
  });

  window.addEventListener("appinstalled", unlock);

  window.matchMedia("(display-mode: standalone)")
    .addEventListener("change", event => {
      if (event.matches) unlock();
    });

  button.addEventListener("click", async () => {
    if (!deferredPrompt) {
      fallback.textContent = platformHelp();
      fallback.hidden = false;
      return;
    }

    const promptEvent = deferredPrompt;
    deferredPrompt = null;
    button.disabled = true;

    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;

      if (choice?.outcome === "dismissed") {
        deferredPrompt = null;
      }
    } catch (error) {
      console.warn("PWA installation failed:", error);
      fallback.textContent = platformHelp();
      fallback.hidden = false;
    } finally {
      button.disabled = false;
    }
  });

  document.addEventListener("keydown", event => {
    if (card.hidden) return;

    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      button.focus();
    }
  }, true);

  document.addEventListener("focusin", event => {
    if (!card.hidden && !card.contains(event.target)) {
      button.focus();
    }
  }, true);

  if (installed()) {
    unlock();
  } else {
    lock();
  }

  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("/sw.js", { scope: "/" })
      .catch(error => console.warn("Service worker registration failed:", error));
  }
})();
