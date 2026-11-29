(function () {
  "use strict";

  if (window.__PTW_OFFLINE_STATUS_INIT) return;
  window.__PTW_OFFLINE_STATUS_INIT = true;

  function initialize() {
    if (document.getElementById("ptw-network-status")) return;

    const banner = document.createElement("div");
    banner.id = "ptw-network-status";
    banner.setAttribute("role", "status");
    banner.setAttribute("aria-live", "polite");

    Object.assign(banner.style, {
      position: "fixed",
      top: "0",
      left: "0",
      right: "0",
      zIndex: "2147483647",
      padding: "12px 16px",
      background: "#a33b20",
      color: "#ffffff",
      textAlign: "center",
      fontSize: "13px",
      fontWeight: "600",
      fontFamily: "Arial, sans-serif",
      boxShadow: "0 2px 10px rgba(0,0,0,.25)",
      display: "none"
    });

    document.body.appendChild(banner);

    function updateStatus() {
      if (!navigator.onLine) {
        banner.textContent =
          "Offline mode: Previously saved pages may be available. Payments require internet.";
        banner.style.background = "#a33b20";
        banner.style.display = "block";
      } else {
        banner.textContent = "Connection restored. Refresh to load the latest information.";
        banner.style.background = "#176b48";
        banner.style.display = "block";
        window.setTimeout(function () {
          if (navigator.onLine) banner.style.display = "none";
        }, 5000);
      }
    }

    window.addEventListener("offline", updateStatus);
    window.addEventListener("online", updateStatus);

    if (!navigator.onLine) updateStatus();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize, { once: true });
  } else {
    initialize();
  }
})();
