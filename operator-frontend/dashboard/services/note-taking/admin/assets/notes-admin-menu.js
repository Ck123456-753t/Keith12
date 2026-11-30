"use strict";

(() => {
  const header = document.querySelector(".topbar");
  if (!header || document.getElementById("ptNotesMenu")) return;

  const links = [
    ["index", "◫", "Overview"],
    ["tasks", "♫", "Audio & Tasks"],
    ["submissions", "▤", "Submissions"],
    ["withdrawals", "＄", "Withdrawals"],
    ["points-packages", "◉", "Points Packages"],
    ["tutorials", "▣", "Tutorials"]
  ];

  const current = location.pathname.replace(/\/+$/, "").split("/").pop() || "index";

  const wrap = document.createElement("div");
  wrap.className = "pt-notes-menu-wrap";
  wrap.id = "ptNotesMenu";

  wrap.innerHTML = `
    <button
      class="pt-notes-menu-trigger"
      id="ptNotesMenuTrigger"
      type="button"
      aria-label="Open Notes navigation"
      aria-expanded="false"
      aria-controls="ptNotesMenuDropdown">
      <span></span><span></span><span></span>
    </button>
    <nav class="pt-notes-menu-dropdown" id="ptNotesMenuDropdown" aria-label="Notes administration">
      <div class="dropdown-label">Notes workspace</div>
      ${links.map(([url, icon, label]) => `
        <a href="${url}" class="${current === url ? "active" : ""}"
           ${current === url ? 'aria-current="page"' : ""}>
          <span class="nav-icon" aria-hidden="true">${icon}</span>
          ${label}
        </a>
      `).join("")}
    </nav>
  `;

  header.appendChild(wrap);

  const trigger = wrap.querySelector("#ptNotesMenuTrigger");
  const menu = wrap.querySelector("#ptNotesMenuDropdown");

  function closeMenu() {
    menu.classList.remove("open");
    trigger.setAttribute("aria-expanded", "false");
  }

  trigger.addEventListener("click", event => {
    event.stopPropagation();
    const open = menu.classList.toggle("open");
    trigger.setAttribute("aria-expanded", String(open));
  });

  document.addEventListener("click", event => {
    if (!wrap.contains(event.target)) closeMenu();
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      closeMenu();
      trigger.focus();
    }
  });
})();
