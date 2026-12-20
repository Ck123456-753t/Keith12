"use strict";

(() => {
  if (!window.location.pathname.startsWith("/dashboard/")) return;
  if (window.PTWInstallPromptInitialized) return;
  window.PTWInstallPromptInitialized = true;
  if (document.getElementById("ptw-pwa-install")) return;

  const manifestLink = document.querySelector('link[rel="manifest"]');
  if (!manifestLink) {
    const link = document.createElement("link");
    link.rel = "manifest";
    link.href = "/manifest.webmanifest";
    document.head.appendChild(link);
  }

  const style = document.createElement("style");
  style.textContent = `
    #ptw-pwa-install {
      --ptw-pwa-bg: #0b1729;
      --ptw-pwa-panel: #101f35;
      --ptw-pwa-text: #f3f7fd;
      --ptw-pwa-muted: #b0bfd3;
      --ptw-pwa-line: rgba(148, 177, 212, .22);
      --ptw-pwa-blue: #367cff;
      position: fixed;
      z-index: 99990;
      right: max(16px, env(safe-area-inset-right));
      bottom: max(16px, env(safe-area-inset-bottom));
      width: min(470px, calc(100vw - 32px));
      max-height: min(82vh, 760px);
      overflow: auto;
      padding: clamp(17px, 3vw, 24px);
      border: 1px solid var(--ptw-pwa-line);
      border-radius: 22px;
      color: var(--ptw-pwa-text);
      background: linear-gradient(145deg, var(--ptw-pwa-panel), var(--ptw-pwa-bg));
      box-shadow: 0 24px 70px rgba(0, 0, 0, .36);
      font: 14px/1.55 Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color-scheme: dark;
    }
    #ptw-pwa-install[hidden], #ptw-pwa-install [hidden] { display: none !important; }
    #ptw-pwa-install .ptw-pwa-head { display: flex; align-items: flex-start; gap: 13px; }
    #ptw-pwa-install .ptw-pwa-logo {
      flex: 0 0 48px; width: 48px; height: 48px; object-fit: contain;
      padding: 5px; border: 1px solid var(--ptw-pwa-line); border-radius: 15px;
      background: rgba(255, 255, 255, .07);
    }
    #ptw-pwa-install .ptw-pwa-heading { flex: 1; min-width: 0; }
    #ptw-pwa-install h2 { margin: 1px 0 3px; font-size: clamp(18px, 4vw, 21px); line-height: 1.25; letter-spacing: -.35px; }
    #ptw-pwa-install .ptw-pwa-kicker { margin: 0; color: #8eb9ff; font-size: 11px; font-weight: 800; letter-spacing: .11em; text-transform: uppercase; }
    #ptw-pwa-install .ptw-pwa-close {
      display: grid; place-items: center; flex: 0 0 34px; width: 34px; height: 34px;
      margin: -5px -5px 0 0; border: 1px solid var(--ptw-pwa-line); border-radius: 11px;
      color: var(--ptw-pwa-muted); background: transparent; font-size: 20px; line-height: 1; cursor: pointer;
    }
    #ptw-pwa-install .ptw-pwa-close:hover { color: var(--ptw-pwa-text); background: rgba(255,255,255,.08); }
    #ptw-pwa-install .ptw-pwa-copy { margin: 15px 0 14px; color: var(--ptw-pwa-muted); font-size: 13px; }
    #ptw-pwa-install .ptw-pwa-copy strong { color: var(--ptw-pwa-text); }
    #ptw-pwa-install .ptw-pwa-benefits { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
    #ptw-pwa-install .ptw-pwa-benefits li { display: flex; align-items: flex-start; gap: 9px; color: var(--ptw-pwa-text); font-size: 12.5px; }
    #ptw-pwa-install .ptw-pwa-check { flex: 0 0 18px; color: #64d6a3; font-weight: 900; }
    #ptw-pwa-install .ptw-pwa-actions { display: flex; flex-wrap: wrap; gap: 9px; margin-top: 18px; }
    #ptw-pwa-install .ptw-pwa-button {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px;
      min-height: 43px; padding: 10px 14px; border: 1px solid var(--ptw-pwa-line);
      border-radius: 12px; color: var(--ptw-pwa-text); background: rgba(255,255,255,.055);
      font: inherit; font-size: 12px; font-weight: 800; cursor: pointer;
    }
    #ptw-pwa-install .ptw-pwa-button:hover { filter: brightness(1.12); }
    #ptw-pwa-install .ptw-pwa-button-primary { flex: 1 1 190px; border-color: var(--ptw-pwa-blue); background: var(--ptw-pwa-blue); color: #fff; }
    #ptw-pwa-install .ptw-pwa-button-help { flex: 1 1 125px; }
    #ptw-pwa-install .ptw-pwa-instructions { margin-top: 14px; padding: 13px; border: 1px solid var(--ptw-pwa-line); border-radius: 14px; background: rgba(255,255,255,.045); }
    #ptw-pwa-install .ptw-pwa-instructions h3 { margin: 0 0 6px; font-size: 13px; }
    #ptw-pwa-install .ptw-pwa-instructions p { margin: 0; color: var(--ptw-pwa-muted); font-size: 12px; }
    #ptw-pwa-install .ptw-pwa-footnote { margin: 12px 0 0; color: var(--ptw-pwa-muted); font-size: 11px; }
    #ptw-pwa-install :focus-visible { outline: 2px solid #8abaff; outline-offset: 3px; }
    html[data-chat-theme="light"] #ptw-pwa-install,
    body[data-chat-theme="light"] #ptw-pwa-install {
      --ptw-pwa-bg: #f6f9ff; --ptw-pwa-panel: #fff; --ptw-pwa-text: #17243a;
      --ptw-pwa-muted: #53647c; --ptw-pwa-line: rgba(57, 83, 119, .2); color-scheme: light;
      box-shadow: 0 24px 70px rgba(22, 39, 67, .2);
    }
    @media (max-width: 520px) {
      #ptw-pwa-install { right: 10px; bottom: max(10px, env(safe-area-inset-bottom)); width: calc(100vw - 20px); max-height: min(86vh, 760px); border-radius: 19px; }
      #ptw-pwa-install .ptw-pwa-actions { display: grid; grid-template-columns: 1fr 1fr; }
      #ptw-pwa-install .ptw-pwa-button-primary, #ptw-pwa-install .ptw-pwa-button-help { min-width: 0; }
    }
    @media (prefers-color-scheme: light) {
      #ptw-pwa-install { --ptw-pwa-bg: #f6f9ff; --ptw-pwa-panel: #fff; --ptw-pwa-text: #17243a; --ptw-pwa-muted: #53647c; --ptw-pwa-line: rgba(57, 83, 119, .2); color-scheme: light; }
      html[data-chat-theme="dark"] #ptw-pwa-install, body[data-chat-theme="dark"] #ptw-pwa-install { --ptw-pwa-bg: #0b1729; --ptw-pwa-panel: #101f35; --ptw-pwa-text: #f3f7fd; --ptw-pwa-muted: #b0bfd3; --ptw-pwa-line: rgba(148, 177, 212, .22); color-scheme: dark; }
    }
    @media (prefers-reduced-motion: no-preference) {
      #ptw-pwa-install { animation: ptw-pwa-enter .24s ease-out both; }
      @keyframes ptw-pwa-enter { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
    }
  `;
  document.head.appendChild(style);

  const card = document.createElement("aside");
  card.id = "ptw-pwa-install";
  card.setAttribute("aria-labelledby", "ptw-pwa-title");
  card.setAttribute("aria-describedby", "ptw-pwa-copy");
  card.setAttribute("aria-live", "polite");
  card.innerHTML = `
    <div class="ptw-pwa-head">
      <img class="ptw-pwa-logo" src="/assets/primetask-logo.svg" alt="PrimeTask Workspace logo" width="48" height="48">
      <div class="ptw-pwa-heading">
        <p class="ptw-pwa-kicker">PrimeTask Workspace</p>
        <h2 id="ptw-pwa-title">Install PrimeTask Workspace</h2>
      </div>
      <button class="ptw-pwa-close" type="button" aria-label="Dismiss installation prompt">×</button>
    </div>
    <p class="ptw-pwa-copy" id="ptw-pwa-copy"><strong>Installing PrimeTask Workspace is mandatory for all members.</strong> You can continue accessing your dashboard in the browser, but whenever the platform detects that it is not running as an installed PWA, this installation prompt will appear.</p>
    <ul class="ptw-pwa-benefits" aria-label="Benefits of installing PrimeTask Workspace">
      <li><span class="ptw-pwa-check" aria-hidden="true">✓</span><span>Real-time job and assignment notifications.</span></li>
      <li><span class="ptw-pwa-check" aria-hidden="true">✓</span><span>Wallet and payment alerts.</span></li>
      <li><span class="ptw-pwa-check" aria-hidden="true">✓</span><span>New messages and announcements.</span></li>
      <li><span class="ptw-pwa-check" aria-hidden="true">✓</span><span>Account security notifications.</span></li>
      <li><span class="ptw-pwa-check" aria-hidden="true">✓</span><span>Faster access from your device.</span></li>
    </ul>
    <div class="ptw-pwa-actions">
      <button class="ptw-pwa-button ptw-pwa-button-primary" type="button" data-ptw-pwa-install>Install PrimeTask</button>
      <button class="ptw-pwa-button ptw-pwa-button-help" type="button" aria-expanded="false" aria-controls="ptw-pwa-instructions">How to Install</button>
    </div>
    <section class="ptw-pwa-instructions" id="ptw-pwa-instructions" aria-live="polite" hidden>
      <h3 data-ptw-pwa-instructions-title>How to install</h3>
      <p data-ptw-pwa-instructions-copy></p>
    </section>
    <p class="ptw-pwa-footnote">The dashboard remains available in your browser. This reminder can appear again until PrimeTask is running as an installed app.</p>
  `;

  document.body.appendChild(card);

  const installButton = card.querySelector("[data-ptw-pwa-install]");
  const helpButton = card.querySelector("[aria-controls='ptw-pwa-instructions']");
  const instructions = card.querySelector("#ptw-pwa-instructions");
  const instructionsTitle = card.querySelector("[data-ptw-pwa-instructions-title]");
  const instructionsCopy = card.querySelector("[data-ptw-pwa-instructions-copy]");
  let deferredInstallPrompt = window.PTWDeferredInstallPrompt || null;

  function isInstalled() {
    return window.matchMedia?.("(display-mode: standalone)")?.matches ||
      window.matchMedia?.("(display-mode: fullscreen)")?.matches ||
      window.navigator.standalone === true;
  }

  function hidePrompt() {
    card.hidden = true;
  }

  function platformInstructions() {
    const ua = navigator.userAgent || "";
    const isIOS = /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isEdge = /Edg\//i.test(ua);
    const isChrome = /Chrome\//i.test(ua) && !isEdge && !/OPR\//i.test(ua);
    const isSafari = /Safari\//i.test(ua) && !/Chrome\//i.test(ua) && !isEdge;

    if (isIOS) {
      return {
        title: "Install on iPhone or iPad",
        body: "Open this page in Safari, tap the Share button, choose “Add to Home Screen,” then tap “Add.” Browser installation prompts are not available on iOS."
      };
    }
    if (isAndroid) {
      if (/Firefox|Fennec/i.test(ua)) {
        return {
          title: "Install on Android",
          body: "This browser may not offer PWA installation. Open PrimeTask in Chrome, tap ⋮, choose “Install app” or “Add to Home screen,” then confirm."
        };
      }
      return {
        title: "Install on Android",
        body: "In Chrome, tap the ⋮ menu and choose “Install app” or “Add to Home screen.” Confirm the install prompt."
      };
    }
    if (isEdge) {
      return {
        title: "Install in Microsoft Edge",
        body: "Select the app icon in the address bar, or open Settings and more (⋯) → Apps → Install this site as an app."
      };
    }
    if (isChrome) {
      return {
        title: "Install in Google Chrome",
        body: "Select the install icon at the right of the address bar, or open ⋮ → Cast, save, and share → Install page as app."
      };
    }
    if (isSafari) {
      return {
        title: "Install in Safari on Mac",
        body: "From the menu bar, choose File → Add to Dock. If that option is unavailable, use a supported browser such as Chrome or Edge."
      };
    }
    return {
      title: "Install from your browser",
      body: "Open your browser’s menu and look for “Install app,” “Install this site as an app,” or “Add to Home Screen.” Use the Install PrimeTask button when your browser offers native installation."
    };
  }

  function showInstructions() {
    const content = platformInstructions();
    instructionsTitle.textContent = content.title;
    instructionsCopy.textContent = content.body;
    instructions.hidden = false;
    helpButton.setAttribute("aria-expanded", "true");
  }

  function onInstallReady(event) {
    event.preventDefault();
    deferredInstallPrompt = event;
    installButton.disabled = false;
  }

  window.addEventListener("beforeinstallprompt", onInstallReady);
  window.addEventListener("ptw:pwa-install-ready", () => {
    if (window.PTWDeferredInstallPrompt) {
      onInstallReady(window.PTWDeferredInstallPrompt);
      window.PTWDeferredInstallPrompt = null;
    }
  });
  window.addEventListener("appinstalled", hidePrompt);

  window.matchMedia?.("(display-mode: standalone)")?.addEventListener?.("change", event => {
    if (event.matches) hidePrompt();
  });

  card.querySelector(".ptw-pwa-close").addEventListener("click", hidePrompt);

  helpButton.addEventListener("click", () => {
    const opening = instructions.hidden;
    if (opening) showInstructions();
    else instructions.hidden = true;
    helpButton.setAttribute("aria-expanded", String(opening));
  });

  installButton.addEventListener("click", async () => {
    if (!deferredInstallPrompt) {
      showInstructions();
      return;
    }

    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    installButton.disabled = true;
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice?.outcome === "accepted") hidePrompt();
    } catch (error) {
      console.warn("PrimeTask PWA install prompt could not be shown:", error.message);
      showInstructions();
    } finally {
      installButton.disabled = false;
    }
  });

  if (isInstalled()) hidePrompt();

  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(error => {
      console.warn("PrimeTask PWA installation support is unavailable:", error.message);
    });
  }
})();