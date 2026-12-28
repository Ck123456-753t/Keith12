"use strict";

(() => {
  function loadPwaInstallPrompt() {
    if (!(window.location.pathname === "/dashboard" || window.location.pathname.startsWith("/dashboard/"))) return;

    if (!document.querySelector('link[rel="manifest"]')) {
      const manifest = document.createElement("link");
      manifest.rel = "manifest";
      manifest.href = "/manifest.webmanifest";
      document.head.appendChild(manifest);
    }

    const appendPromptScript = () => {
      if (document.querySelector('script[data-ptw-pwa-install-prompt]')) return;
      const script = document.createElement("script");
      script.src = "/assets/js/pwa-install-prompt.js?v=20261221-3";
      script.defer = true;
      script.dataset.ptwPwaInstallPrompt = "true";
      document.head.appendChild(script);
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", appendPromptScript, { once: true });
    } else appendPromptScript();
  }

  if ((window.location.pathname === "/dashboard" || window.location.pathname.startsWith("/dashboard/"))) {
    window.addEventListener("beforeinstallprompt", event => {
      event.preventDefault();
      window.PTWDeferredInstallPrompt = event;
      window.dispatchEvent(new Event("ptw:pwa-install-ready"));
    });
    loadPwaInstallPrompt();
  }

  const hostname = window.location.hostname;
  const isLocal = ["localhost", "127.0.0.1", "::1", "::"].includes(hostname);
  const isHttps = window.location.protocol === "https:";

  const meta = document.querySelector('meta[name="ptw-api-base"]');
  const metaBase = meta ? meta.content.trim() : "";

  let apiBase = "";

  if (
    typeof window.PTW_API_BASE === "string" &&
    window.PTW_API_BASE.trim()
  ) {
    apiBase = window.PTW_API_BASE.trim();
  } else if (metaBase) {
    apiBase = metaBase;
  } else if (isLocal) {
    apiBase = "http://127.0.0.1:5001/api";
  } else {
    // Both Vercel portals proxy /api to the shared backend on this origin;
    // upstream API: https://primetask-workspace.onrender.com/api
    apiBase = "/api";
  }

  apiBase = apiBase.replace(/\/+$/, "");

  if (!apiBase) {
    console.error(
      "PrimeTask API is not configured. Set window.PTW_API_BASE " +
      "or add a ptw-api-base meta tag with the production API URL."
    );
    return;
  }

  let parsed;

  try {
    parsed = new URL(apiBase, window.location.origin);
  } catch {
    console.error("PrimeTask API URL is invalid.");
    return;
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    console.error("PrimeTask API must use HTTP or HTTPS.");
    return;
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    console.error(
      "PrimeTask API URL must not contain credentials, query parameters or a fragment."
    );
    return;
  }

  const pointsToLocalhost = [
    "localhost",
    "127.0.0.1",
    "::1"
  ].includes(parsed.hostname);

  if (!isLocal && pointsToLocalhost) {
    console.error("Production cannot use a localhost API URL.");
    return;
  }

  if (isHttps && parsed.protocol !== "https:") {
    console.error("An HTTPS website requires an HTTPS API URL.");
    return;
  }

  window.PTW_API_BASE = apiBase.startsWith("/")
    ? apiBase
    : parsed.origin + parsed.pathname.replace(/\/+$/, "");
  const resolvedApiBase = window.PTW_API_BASE;
  window.PTW_AUTH_API_REGISTER = `${resolvedApiBase}/auth/register`;
  window.PTW_AUTH_API_LOGIN = `${resolvedApiBase}/auth/login`;
  window.PTW_AUTH_API_ME = `${resolvedApiBase}/auth/me`;
  window.PTW_AUTH_API_LOGOUT = `${resolvedApiBase}/auth/logout`;

  window.PTW_REFERRAL_API_ME = `${resolvedApiBase}/referrals/me`;

  function pushBase64UrlToBytes(value) {
    const padding = "=".repeat((4 - value.length % 4) % 4);
    const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
    const raw = window.atob(base64);
    return Uint8Array.from(raw, character => character.charCodeAt(0));
  }

  async function registerPtwServiceWorker() {
    if (!("serviceWorker" in navigator)) {
      throw new Error("This browser does not support service workers.");
    }

    const registration = await navigator.serviceWorker.register("/sw.js", {
      scope: "/"
    });

    if ("Notification" in window && Notification.permission === "granted") {
      const existing = await registration.pushManager.getSubscription();
      if (existing) {
        fetch(`${resolvedApiBase}/notifications/push/subscriptions`, {
          method: "POST",
          credentials: "include",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json"
          },
          body: JSON.stringify(existing.toJSON())
        }).catch(() => {});
      }
    }

    return registration;
  }

  window.PTWEnablePushNotifications = async function () {
    if (!("Notification" in window) || !("PushManager" in window)) {
      throw new Error("This browser does not support push notifications.");
    }

    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      throw new Error(
        permission === "denied"
          ? "Notifications are blocked. Change this site's permission in browser settings."
          : "Notification permission was not granted."
      );
    }

    const registration = await registerPtwServiceWorker();
    const keyResponse = await fetch(`${resolvedApiBase}/notifications/push/public-key`, {
      credentials: "omit",
      headers: { Accept: "application/json" }
    });
    const keyData = await keyResponse.json().catch(() => ({}));

    if (!keyResponse.ok || !keyData.enabled || !keyData.publicKey) {
      throw new Error(keyData.message || "Push notifications are not configured on the server.");
    }

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: pushBase64UrlToBytes(keyData.publicKey)
      });
    }

    const saveResponse = await fetch(`${resolvedApiBase}/notifications/push/subscriptions`, {
      method: "POST",
      credentials: "include",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify(subscription.toJSON())
    });
    const saveData = await saveResponse.json().catch(() => ({}));

    if (!saveResponse.ok || saveData.success === false) {
      throw new Error(saveData.message || "Could not register this device for notifications.");
    }

    return saveData;
  };

  const currentPath = window.location.pathname;
  const isMemberAppPath =
    currentPath === "/auth/login" ||
    currentPath === "/auth/login/" ||
    currentPath === "/dashboard" ||
    currentPath.startsWith("/dashboard/");

  if ("serviceWorker" in navigator && isMemberAppPath) {
    window.addEventListener("load", () => {
      registerPtwServiceWorker().catch(error => {
        console.warn("PrimeTask background notifications unavailable:", error.message);
      });
    }, { once: true });
  }
})();
