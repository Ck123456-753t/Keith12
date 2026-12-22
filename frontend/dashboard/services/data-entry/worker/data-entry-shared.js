"use strict";

(() => {
  const menuButton = document.getElementById("deMenuButton");
  const menuPanel = document.getElementById("deMenuPanel");
  if (!menuButton || !menuPanel) return;

  const setOpen = open => {
    menuButton.setAttribute("aria-expanded", String(open));
    menuPanel.hidden = !open;
  };

  menuButton.addEventListener("click", event => {
    event.stopPropagation();
    setOpen(menuButton.getAttribute("aria-expanded") !== "true");
  });

  document.addEventListener("click", event => {
    if (!menuPanel.contains(event.target) && !menuButton.contains(event.target)) {
      setOpen(false);
    }
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && menuButton.getAttribute("aria-expanded") === "true") {
      setOpen(false);
      menuButton.focus();
    }
  });

  const currentFile = window.location.pathname.split("/").pop().replace(/\.html$/, "") || "index";
  menuPanel.querySelectorAll("a[data-page]").forEach(link => {
    if (link.dataset.page === currentFile) link.setAttribute("aria-current", "page");
  });
})();