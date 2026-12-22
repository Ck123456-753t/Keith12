"use strict";

(() => {
  const mount = document.querySelector("[data-de-admin-menu]");
  if (!mount) return;

  const activePage = mount.dataset.activePage || "index";
  const pages = [
    ["Operations", [
      ["index", "Overview"], ["jobs", "Jobs"], ["in-progress", "In progress"],
      ["submissions", "Submissions"], ["withdrawals", "Withdrawals"]
    ]],
    ["Finance & reporting", [
      ["bid-purchases", "Bid purchases"], ["bid-packages", "Bid packages"],
      ["earnings", "Earnings"], ["transactions", "Transactions"], ["reports", "Reports"]
    ]]
  ];

  mount.innerHTML = `
    <button class="de-admin-menu-button" id="deAdminMenuButton" type="button" aria-label="Open Data Entry admin navigation" aria-controls="deAdminMenuPanel" aria-expanded="false"><span aria-hidden="true">☰</span><span>Admin navigation</span><span aria-hidden="true">⌄</span></button>
    <nav class="de-admin-menu-panel" id="deAdminMenuPanel" aria-label="Data Entry admin pages" hidden>
      ${pages.map(([group, items]) => `
        <div class="de-admin-menu-group"><div class="de-admin-menu-label">${group}</div>
          ${items.map(([page, label]) => `<a href="${page}.html"${page === activePage ? ' aria-current="page" class="active"' : ""}>${label}</a>`).join("")}
        </div>`).join("")}
    </nav>`;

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