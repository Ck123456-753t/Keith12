"use strict";

(() => {
  const button = document.getElementById("deAdminMenuButton");
  const panel = document.getElementById("deAdminMenuPanel");
  if (!button || !panel) return;

  const setOpen = open => {
    button.setAttribute("aria-expanded", String(open));
    panel.hidden = !open;
  };

  button.addEventListener("click", event => {
    event.stopPropagation();
    setOpen(button.getAttribute("aria-expanded") !== "true");
  });

  document.addEventListener("click", event => {
    if (!button.contains(event.target) && !panel.contains(event.target)) setOpen(false);
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && button.getAttribute("aria-expanded") === "true") {
      setOpen(false);
      button.focus();
    }
  });

  const page = window.location.pathname.split("/").pop().replace(/\.html$/, "") || "index";
  panel.querySelectorAll("a[href]").forEach(link => {
    const target = link.getAttribute("href").replace(/\.html$/, "");
    if (target === page) {
      link.setAttribute("aria-current", "page");
      link.classList.add("active");
    }
  });
})();