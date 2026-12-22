"use strict";

(() => {
  const mount = document.querySelector("[data-de-menu]");
  if (!mount) return;

  const isGuide = mount.dataset.deMenu === "guide";
  const currentFile = window.location.pathname.split("/").pop().replace(/\.html$/, "") || "index";

  if (isGuide) {
    mount.innerHTML = `
      <button class="de-menu-button" id="deMenuButton" type="button" aria-label="Open Data Entry guide navigation" aria-controls="deMenuPanel" aria-expanded="false"><span aria-hidden="true">☰</span><span>Guide menu</span><span class="de-menu-chevron" aria-hidden="true">⌄</span></button>
      <nav class="de-menu-panel" id="deMenuPanel" aria-label="Data Entry guide navigation" hidden>
        <div class="de-menu-group"><div class="de-menu-label">Field guide</div>
          <a class="de-menu-link" href="#top"><span class="de-menu-icon">⌂</span>Overview</a>
          <a class="de-menu-link" href="#tools"><span class="de-menu-icon">▦</span>Tools &amp; apps</a>
          <a class="de-menu-link" href="#workflow"><span class="de-menu-icon">↗</span>Workflow</a>
          <a class="de-menu-link" href="#practice"><span class="de-menu-icon">▤</span>Practice datasets</a>
          <a class="de-menu-link" href="#mobile"><span class="de-menu-icon">▯</span>Phone guide</a>
          <a class="de-menu-link" href="#quality"><span class="de-menu-icon">✓</span>Quality control</a>
          <a class="de-menu-link" href="#exercises"><span class="de-menu-icon">◎</span>Practice tasks</a>
          <a class="de-menu-link" href="#faq"><span class="de-menu-icon">?</span>Help desk</a>
        </div>
        <div class="de-menu-footer"><a class="de-menu-link" href="/dashboard/services/data-entry/worker/index.html"><span class="de-menu-icon">↗</span>Open worker dashboard</a></div>
      </nav>`;
  } else {
    const activePage = mount.dataset.activePage || currentFile;
    mount.innerHTML = `
      <div class="de-menu-bar">
        <a class="brand" href="index.html" aria-label="PrimeTask Data Entry dashboard">
          <span class="brand-mark">PT</span>
          <span><span class="brand-name">PrimeTask</span><span class="brand-sub">Data Entry Workspace</span></span>
        </a>
        <div class="de-menu-wrap">
          <button class="de-menu-button" id="deMenuButton" type="button" aria-label="Open Data Entry navigation" aria-controls="deMenuPanel" aria-expanded="false"><span aria-hidden="true">☰</span><span>Workspace menu</span><span class="de-menu-chevron" aria-hidden="true">⌄</span></button>
          <nav class="de-menu-panel" id="deMenuPanel" aria-label="Data Entry workspace navigation" hidden>
            <div class="de-menu-group"><div class="de-menu-label">Work</div>
              <a class="de-menu-link" data-page="index" href="index.html"><span class="de-menu-icon">⌂</span>Dashboard</a>
              <a class="de-menu-link" data-page="jobs" href="jobs.html"><span class="de-menu-icon">▤</span>Available orders</a>
              <a class="de-menu-link" data-page="my-jobs" href="my-jobs.html"><span class="de-menu-icon">◷</span>My orders</a>
              <a class="de-menu-link" data-page="submissions" href="submissions.html"><span class="de-menu-icon">✓</span>Submissions</a>
            </div>
            <div class="de-menu-group"><div class="de-menu-label">Bids &amp; earnings</div>
              <a class="de-menu-link" data-page="bids" href="bids.html"><span class="de-menu-icon">◇</span>My bids</a>
              <a class="de-menu-link" data-page="buy-bids" href="buy-bids.html"><span class="de-menu-icon">＋</span>Buy bids</a>
              <a class="de-menu-link" data-page="earnings" href="earnings.html"><span class="de-menu-icon">$</span>Earnings &amp; transactions</a>
              <a class="de-menu-link" data-page="withdrawals" href="withdrawals.html"><span class="de-menu-icon">⇧</span>Withdrawals</a>
            </div>
            <div class="de-menu-footer">
              <a class="de-menu-link" data-page="profile" href="profile.html"><span class="de-menu-icon">◎</span>My profile</a>
              <a class="de-menu-link" href="/data-entry.html"><span class="de-menu-icon">▧</span>Learning guide</a>
            </div>
          </nav>
        </div>
      </div>`;

    mount.querySelectorAll("a[data-page]").forEach(link => {
      if (link.dataset.page === activePage) link.setAttribute("aria-current", "page");
    });
  }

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

})();