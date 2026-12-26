"use strict";

(() => {
  const $ = selector => document.querySelector(selector);
  const content = $("#content");
  const labels = {
    overview: "Executive overview", deviceTransfers: "Device transfers", members: "People & membership", notifications: "Account notifications", leaderboard: "Leaderboard", minutes: "Minute intelligence",
    referrals: "Referral network", wallets: "Financial observatory", jobs: "Global work monitor", jobAvailability: "Job availability & archive management",
    activity: "Activity & audit", announcements: "Founder announcements", profile: "My profile"
  };
  const state = { view: "overview", csrf: null, founder: null, membersPage: 1, leaderboardPage: 1, leaderboardQuery: "", minutesPage: 1, jobsPage: 1, activityPage: 1, membersQuery: "", membersStatus: "", accountNotificationsPage: 1, accountNotificationsQuery: "", accountNotificationsRole: "", accountNotificationsSubscription: "", jobsService: "", jobsStatus: "", activityQuery: "", jobAvailabilityPage: 1, jobAvailabilityStatus: "", jobAvailabilityService: "", jobAvailabilityCategory: "", jobAvailabilitySource: "", jobAvailabilitySearch: "" };
  const esc = value => String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
  const number = value => Number(value || 0).toLocaleString();
  const money = cents => `$${(Number(cents || 0) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const date = value => value ? new Date(value).toLocaleString() : "—";
  const name = user => user ? ([user.firstName, user.lastName].filter(Boolean).join(" ") || user.username || "Member") : "—";
  const memberAvatar = user => {
    const initials = (user.fullName || user.username || "M").trim().slice(0, 1).toUpperCase();
    return `<span class="member-avatar" aria-hidden="true"><span>${esc(initials)}</span>${user.profilePictureUrl ? `<img src="${esc(user.profilePictureUrl)}" alt="" loading="lazy">` : ""}</span>`;
  };
  function watchMemberAvatarImages() {
    content.querySelectorAll(".member-avatar img").forEach(image => {
      image.addEventListener("error", () => image.remove(), { once: true });
      if (image.complete && image.naturalWidth === 0) image.remove();
    });
  }
  const badge = value => `<span class="badge ${esc(String(value || "unknown").toLowerCase().replace(/[^a-z0-9-]/g, "-"))}">${esc(value || "unknown")}</span>`;

  async function api(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    if (options.method && options.method !== "GET" && state.csrf) headers["X-Founder-CSRF"] = state.csrf;
    const response = await fetch(`/api/founder${path}`, {
      credentials: "include", ...options, headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    });
    const result = await response.json().catch(() => ({}));
    if (response.status === 401 || response.status === 403) {
      if (path !== "/auth/login") location.replace("/login.html");
      throw new Error(result.message || "Founder access is not authorized.");
    }
    if (!response.ok || !result.success) throw new Error(result.message || "Request failed.");
    if (result.csrfToken) state.csrf = result.csrfToken;
    return result;
  }

  function toast(message) {
    const node = $("#toast");
    node.textContent = message;
    node.classList.add("show");
    clearTimeout(toast.timeout);
    toast.timeout = setTimeout(() => node.classList.remove("show"), 3000);
  }

  function setView(view) {
    state.view = view;
    $("#crumb").textContent = labels[view] || "Executive overview";
    document.querySelectorAll(".nav-item[data-view]").forEach(item => item.classList.toggle("active", item.dataset.view === view));
    $("#sidebar").classList.remove("open");
    render().catch(error => showError(error));
  }

  function pageHead(title, description, action = "") {
    return `<div class="page-head"><div><p class="eyebrow">PRIMETASK WORKSPACE / FOUNDER${state.founder?.username ? ` @${esc(state.founder.username)}` : ""}</p><h1>${title}</h1><p>${description}</p></div>${action}</div>`;
  }

  function updateFounderIdentity() {
    if (!state.founder) return;
    const displayName = state.founder.username ? `Founder @${state.founder.username}` : "Founder";
    $("#founderIdentity").textContent = displayName;
    const avatar = $("#founderAvatar");
    avatar.replaceChildren();
    if (state.founder.profilePictureUrl) {
      const image = document.createElement("img");
      image.src = state.founder.profilePictureUrl;
      image.alt = "";
      avatar.append(image);
    } else {
      avatar.textContent = (state.founder.firstName || "F").slice(0, 1).toUpperCase();
    }
    avatar.setAttribute("aria-label", `${displayName} profile`);
  }

  function panel(title, body, note = "") {
    return `<section class="panel"><div class="panel-head"><h2>${title}</h2>${note ? `<small>${note}</small>` : ""}</div>${body}</section>`;
  }

  function table(headers, rows, empty = "No records found.") {
    return `<div class="table-wrap"><table><thead><tr>${headers.map(head => `<th>${head}</th>`).join("")}</tr></thead><tbody>${rows || `<tr><td colspan="${headers.length}" class="empty-state">${empty}</td></tr>`}</tbody></table></div>`;
  }

  function pagination(page, pages, callbackName) {
    return `<div class="pagination"><span>Page ${page} of ${Math.max(1, pages)}</span><button class="button button-small" data-page-action="${callbackName}" data-page="${Math.max(1, page - 1)}" ${page <= 1 ? "disabled" : ""}>Previous</button><button class="button button-small" data-page-action="${callbackName}" data-page="${Math.min(Math.max(1, pages), page + 1)}" ${page >= pages ? "disabled" : ""}>Next</button></div>`;
  }

  function showError(error) {
    content.innerHTML = `<div class="error-state">${esc(error.message || "Could not load this section.")} <button class="button button-small" id="retry">Retry</button></div>`;
    $("#retry")?.addEventListener("click", () => render().catch(showError));
  }

  async function renderOverview() {
    const result = await api("/dashboard");
    const m = result.metrics;
    const memberRows = result.recentMembers.map(user => `<tr><td><span class="strong">${esc(name(user))}</span><span class="subline">@${esc(user.username)}</span></td><td>${badge(user.status)}</td><td>${esc(user.selectedService || "—")}</td><td>${date(user.createdAt)}</td></tr>`).join("");
    const services = m.serviceJobs.map(item => `<div class="service-row"><span>${esc(item.service.replaceAll("-", " "))}</span><div class="bar-track"><div class="bar-fill" style="width:${m.totalJobs ? Math.max(2, item.total / m.totalJobs * 100) : 0}%"></div></div><strong>${number(item.total)}</strong></div>`).join("");
    const events = result.recentSecurityEvents.map(event => `<div class="list-row"><div><strong>${esc(event.message || event.eventType)}</strong><small>${esc(event.userId?.username || "Platform event")} · ${date(event.createdAt)}</small></div>${badge(event.outcome)}</div>`).join("");
    const walletTotal = m.wallets.reduce((sum, wallet) => sum + wallet.availableCents, 0);
    content.innerHTML = `${pageHead("Executive overview", `Company snapshot · data refreshed ${date(result.generatedAt)}`)}
      <div class="quote-card"><div class="quote-mark">“</div><div><blockquote>GREAT COMPANIES ARE NOT BUILT BY THOUSANDS, BUT BY THOSE WHO BELIEVED ONCE.</blockquote><small>FOUNDER MESSAGE</small></div></div>
      <div class="metric-grid">
        <article class="metric-card"><div class="metric-top">Registered members <span class="metric-icon">♙</span></div><div class="metric-value">${number(m.totalMembers)}</div><div class="metric-foot">${number(m.newMembersToday)} joined in the last 24 hours</div></article>
        <article class="metric-card"><div class="metric-top">Active members <span class="metric-icon">✓</span></div><div class="metric-value">${number(m.activeMembers)}</div><div class="metric-foot">${number(m.inactiveMembers)} inactive · ${number(m.suspendedMembers)} suspended</div></article>
        <article class="metric-card"><div class="metric-top">Jobs across services <span class="metric-icon">▤</span></div><div class="metric-value">${number(m.totalJobs)}</div><div class="metric-foot">Current canonical service records</div></article>
        <article class="metric-card"><div class="metric-top">Available minutes <span class="metric-icon">◷</span></div><div class="metric-value">${number(m.minuteBalance.available)}</div><div class="metric-foot">${number(m.minuteBalance.purchased)} purchased · ${number(m.minuteBalance.spent)} spent</div></article>
      </div>
      <div class="metric-grid">
        <article class="metric-card"><div class="metric-top">New this week <span class="metric-icon">↗</span></div><div class="metric-value">${number(m.newMembersThisWeek)}</div><div class="metric-foot">Member registrations</div></article>
        <article class="metric-card"><div class="metric-top">Wallet balances <span class="metric-icon">＄</span></div><div class="metric-value">${money(walletTotal)}</div><div class="metric-foot">Aggregate across monitored USD wallet collections</div></article>
        <article class="metric-card"><div class="metric-top">Service departments <span class="metric-icon">▦</span></div><div class="metric-value">${m.serviceJobs.length}</div><div class="metric-foot">Data from service-specific job records</div></article>
        <article class="metric-card"><div class="metric-top">Session <span class="metric-icon">●</span></div><div class="metric-value" style="font-size:18px">Protected</div><div class="metric-foot">Founder-only · refresh to update figures</div></article>
      </div>
      <div class="two-col">${panel("Work distribution by service", `<div class="service-list">${services || `<div class="empty-state">No service job records found.</div>`}</div>`, `${number(m.totalJobs)} records`)}${panel("Recent security events", `<div class="list-stack">${events || `<div class="empty-state">No recent security events.</div>`}</div>`, "Last 7 days")}</div>
      ${panel("Recently registered members", table(["Member", "Status", "Selected service", "Registered"], memberRows, "No recent member records."))}`;
  }

  async function renderMembers() {
    const params = new URLSearchParams({ page: state.membersPage, limit: 15, q: state.membersQuery, status: state.membersStatus });
    const result = await api(`/users?${params}`);
    const rows = result.data.map(user => {
      const nextStatus = user.status === "active" ? "suspended" : "active";
      const actionLabel = nextStatus === "active" ? "Reactivate" : "Suspend";
      const membership = user.membership
        ? `${badge(user.membership.status)}<span class="subline">${esc(user.membership.planKey || "Membership")}</span>`
        : `<span class="muted">No record</span>`;
      return `<tr><td><div class="member-identity">${memberAvatar(user)}<div><span class="strong">${esc(user.fullName)}</span><span class="subline">@${esc(user.username)} · ${esc(user.email)}</span></div></div></td><td>${badge(user.status)}</td><td>${membership}</td><td>${number(user.minutes.availableMinutes)} min</td><td>${esc(user.upline?.username || "—")}</td><td>${date(user.registeredAt)}</td><td><button class="inline-link" data-member="${esc(user.id)}">Inspect →</button><button class="button button-small" data-member-status="${esc(user.id)}" data-status="${nextStatus}" data-name="${esc(user.fullName)}">${actionLabel}</button></td></tr>`;
    }).join("");
    content.innerHTML = `${pageHead("People & membership", "Account access and membership are separate: suspend or reactivate sign-in without granting, renewing, or removing a membership.")}
      ${panel("Member directory", `<div class="toolbar"><input id="memberSearch" type="search" placeholder="Search name, username, email or ID" value="${esc(state.membersQuery)}"><select id="memberStatus"><option value="">All account statuses</option>${["active", "inactive", "suspended"].map(status => `<option value="${status}" ${state.membersStatus === status ? "selected" : ""}>${status}</option>`).join("")}</select><button class="button button-primary" id="memberApply">Search members</button></div>${table(["Member", "Account access", "Membership record", "Minutes", "Upline", "Joined", "Profile / access"], rows, "No members match these filters.")}${pagination(result.pagination.page, result.pagination.pages, "members")}`, `${number(result.pagination.total)} members`)}`;
    watchMemberAvatarImages();
    $("#memberApply").onclick = () => { state.membersQuery = $("#memberSearch").value.trim(); state.membersStatus = $("#memberStatus").value; state.membersPage = 1; render().catch(showError); };
    content.querySelectorAll("[data-member]").forEach(button => button.addEventListener("click", () => renderMember(button.dataset.member)));
    content.querySelectorAll("[data-member-status]").forEach(button => button.addEventListener("click", () => {
      openMemberStatusModal(button.dataset.memberStatus, button.dataset.status, button.dataset.name, renderMembers);
    }));
  }

  async function renderAccountNotifications() {
    const params = new URLSearchParams({
      page: state.accountNotificationsPage,
      limit: 20,
      q: state.accountNotificationsQuery,
      role: state.accountNotificationsRole,
      subscription: state.accountNotificationsSubscription
    });
    const result = await api(`/notification-subscriptions?${params}`);
    const rows = result.data.map(account => `<tr>
      <td><div class="member-identity">${memberAvatar({ fullName: account.name, username: account.username })}<div><span class="strong">${esc(account.name)}</span><span class="subline">@${esc(account.username)} · ${esc(account.email)}</span></div></div></td>
      <td>${badge(account.role)}</td><td>${badge(account.status)}</td>
      <td>${account.subscription.enabled ? `${badge("enabled")}<span class="subline">Since ${date(account.subscription.subscribedAt)}</span>` : badge("disabled")}</td>
      <td>${account.subscription.enabled ? `<span class="muted">Enabled</span>` : `<button class="button button-small button-primary" type="button" data-enable-account-notifications="${esc(account.id)}">Enable in-app</button>`}</td>
    </tr>`).join("");
    content.innerHTML = `${pageHead("Account notifications", "Review in-app notification subscriptions for every account. This setting controls delivery to the authenticated account’s notification center; it does not grant browser or operating-system push permission.", `<button class="button" id="accountNotificationsRefresh" type="button">Refresh</button>`)}
      ${panel("Account subscription directory", `<div class="toolbar"><input id="accountNotificationsSearch" type="search" placeholder="Search name, username, email or ID" value="${esc(state.accountNotificationsQuery)}"><select id="accountNotificationsRole"><option value="">All account roles</option>${[["user", "Members"], ["admin", "Administrators"], ["founder", "Founders"], ["notes_operator", "Staff / notes operators"]].map(([role, title]) => `<option value="${role}" ${state.accountNotificationsRole === role ? "selected" : ""}>${title}</option>`).join("")}</select><select id="accountNotificationsSubscription"><option value="">All subscription states</option><option value="enabled" ${state.accountNotificationsSubscription === "enabled" ? "selected" : ""}>Enabled</option><option value="disabled" ${state.accountNotificationsSubscription === "disabled" ? "selected" : ""}>Disabled</option><option value="missing" ${state.accountNotificationsSubscription === "missing" ? "selected" : ""}>Missing legacy record</option></select><button class="button button-primary" id="accountNotificationsApply" type="button">Filter accounts</button></div>${table(["Account", "Role", "Account status", "In-app subscription", "Action"], rows, "No accounts match these filters.")}${pagination(result.pagination.page, result.pagination.pages, "accountNotifications")}`, `${number(result.pagination.total)} accounts`)}`;
    watchMemberAvatarImages();
    $("#accountNotificationsApply").onclick = () => {
      state.accountNotificationsQuery = $("#accountNotificationsSearch").value.trim();
      state.accountNotificationsRole = $("#accountNotificationsRole").value;
      state.accountNotificationsSubscription = $("#accountNotificationsSubscription").value;
      state.accountNotificationsPage = 1;
      render().catch(showError);
    };
    $("#accountNotificationsRefresh").onclick = () => render().catch(showError);
    content.querySelectorAll("[data-enable-account-notifications]").forEach(button => {
      button.onclick = async () => {
        button.disabled = true;
        try {
          const response = await api(`/notification-subscriptions/${encodeURIComponent(button.dataset.enableAccountNotifications)}/enable`, { method: "PATCH", body: {} });
          toast(response.account.changed ? "In-app notifications enabled for account." : "In-app notifications were already enabled.");
          await renderAccountNotifications();
        } catch (error) {
          button.disabled = false;
          toast(error.message || "Could not enable in-app notifications.");
        }
      };
    });
  }

  async function renderLeaderboard() {
    const params = new URLSearchParams({ page: state.leaderboardPage, limit: 12, q: state.leaderboardQuery });
    const [configResult, summaryResult, memberResult, snapshotsResult] = await Promise.all([
      api("/leaderboard/config"),
      api("/leaderboard/summary"),
      api(`/leaderboard/members?${params}`),
      api("/leaderboard/snapshots?page=1&limit=5")
    ]);
    const entries = memberResult.data || [];
    const memberCards = entries.map(member => {
      const picture = `<span>${esc((member.fullName || "M").slice(0, 1).toUpperCase())}</span>`;
      const walletNames = { main: "Main wallet", transcription: "Transcription wallet", noteTaking: "Note-taking wallet" };
      const walletRows = Object.entries(member.wallets || {}).map(([category, balance]) => `<div class="lb-wallet-row"><span>${walletNames[category] || esc(category)}</span><strong>${money(Math.round(balance.usd * 100))} · ${number(balance.points)} pts</strong></div>`).join("") || `<p class="muted">No available wallet balances.</p>`;
      const displayFirst = member.settings?.displayFirstName ?? member.fullName.split(" ")[0] ?? "";
      const displayLast = member.settings?.displayLastName ?? member.fullName.split(" ").slice(1).join(" ");
      return `<article class="lb-member-card" data-lb-member="${esc(member.memberId)}">
        <div class="lb-member-head"><div class="lb-avatar">${picture}</div><div class="lb-member-title"><small>Current position ${number(member.position)}</small><h3>${esc(member.fullName)}</h3><strong class="lb-total">${number(member.totalPoints)} points</strong></div><div class="lb-badges">${member.featured ? `<span class="lb-badge">Featured</span>` : ""}${member.visible ? `<span class="lb-badge lb-published">Visible</span>` : `<span class="lb-badge lb-hidden">Hidden</span>`}</div></div>
        <div class="lb-wallet-list">${walletRows}${member.totalWithdrawals ? `<div class="lb-wallet-row"><span>Total withdrawals</span><strong>${money(Math.round(member.totalWithdrawals.usd * 100))} · ${number(member.totalWithdrawals.points)} pts</strong></div>` : ""}</div>
        <div class="lb-controls"><label>Displayed first name<input data-lb-first value="${esc(displayFirst)}" maxlength="60"></label><label>Displayed last name<input data-lb-last value="${esc(displayLast)}" maxlength="60"></label><label>Manual position<input data-lb-rank type="number" min="1" step="1" value="${member.manualRank || ""}" placeholder="Automatic"></label><label class="lb-check"><input data-lb-visible type="checkbox" ${member.visible ? "checked" : ""}> Publicly visible</label><label class="lb-check"><input data-lb-featured type="checkbox" ${member.featured ? "checked" : ""}> Feature member</label><label class="lb-check"><input data-lb-withdrawals type="checkbox" ${member.settings?.showWithdrawals ? "checked" : ""}> Show withdrawals publicly</label><button class="button button-primary" data-lb-save>Save member</button></div>
        <form class="lb-adjust-form"><h4>Wallet adjustment</h4><div class="lb-controls"><label>Wallet<select name="category"><option value="main">Main wallet</option><option value="transcription">Transcription wallet</option><option value="noteTaking">Note-taking wallet</option></select></label><label>Action<select name="direction"><option value="credit">Credit</option><option value="debit">Debit</option></select></label><label>Amount (USD)<input name="amount" type="number" min="0.01" max="9999999.99" step="0.01" required></label><label>Required reason<input name="reason" maxlength="500" required></label><button class="button button-primary" type="submit">Review adjustment</button></div></form>
        <div class="lb-history"><button class="button" data-lb-history>Load financial history</button><div data-lb-history-content></div></div>
        <div class="lb-picture"><label class="button" for="lb-picture-${esc(member.memberId)}">Update profile picture</label><input id="lb-picture-${esc(member.memberId)}" data-lb-picture type="file" accept="image/jpeg,image/png,image/webp" hidden></div>
      </article>`;
    }).join("");
    const snapshots = (snapshotsResult.data || []).map(item => `<div class="lb-snapshot"><span>${date(item.createdAt)} · ${number(item.memberCount)} members</span><button class="inline-link" data-lb-snapshot="${esc(item._id)}">View</button></div>`).join("") || `<p class="muted">No saved rankings yet.</p>`;
    const summary = summaryResult.totals || {};
    content.innerHTML = `${pageHead("Leaderboard", "Founder-only ranking controls, financial review, and wallet adjustments. Points are always derived from available wallet balances.")}
      <section class="metric-grid"><article class="metric-card"><span>Total available balances</span><strong>${money(summary.availableCents)}</strong></article><article class="metric-card"><span>Main wallet balances</span><strong>${money(summary.byWallet?.mainCents)}</strong></article><article class="metric-card"><span>Transcription balances</span><strong>${money(summary.byWallet?.transcriptionCents)}</strong></article><article class="metric-card"><span>Note-taking balances</span><strong>${money(summary.byWallet?.noteTakingCents)}</strong></article><article class="metric-card"><span>Completed withdrawals</span><strong>${money(summary.paidWithdrawalsCents)}</strong></article></section>
      <section class="panel lb-settings"><div><h2>Publication controls</h2><p class="muted">Public visibility is off until you enable and publish it.</p></div><label><input id="lb-enabled" type="checkbox" ${configResult.config.enabled ? "checked" : ""}> Enable leaderboard</label><label><input id="lb-published" type="checkbox" ${configResult.config.published ? "checked" : ""}> Publish to members</label><button class="button button-primary" id="lb-save-config">Save publication settings</button><button class="button" id="lb-create-snapshot">Preserve current ranking</button></section>
      ${panel("Rank history", snapshots)}
      ${panel("Search member rankings", `<div class="toolbar"><input id="lb-search" type="search" placeholder="Search member full name" value="${esc(state.leaderboardQuery)}"><button class="button button-primary" id="lb-search-button">Search</button></div><div class="lb-member-grid">${memberCards || `<div class="empty-state">No members found.</div>`}</div>${pagination(memberResult.pagination.page, memberResult.pagination.pages, "leaderboard")}`, `${number(memberResult.pagination.total)} members`)}`;
    $("#lb-search-button").onclick = () => { state.leaderboardQuery = $("#lb-search").value.trim(); state.leaderboardPage = 1; renderLeaderboard().catch(showError); };
    $("#lb-save-config").onclick = async () => {
      const enabled = $("#lb-enabled").checked;
      const published = $("#lb-published").checked;
      try { await api("/leaderboard/config", { method: "PATCH", body: { enabled, published } }); toast("Leaderboard publication settings saved."); }
      catch (error) { toast(error.message); }
    };
    $("#lb-create-snapshot").onclick = async () => {
      if (!window.confirm("Preserve a snapshot of the current visible rankings?")) return;
      try { await api("/leaderboard/snapshots", { method: "POST", body: { reason: "Founder saved ranking snapshot" } }); toast("Ranking snapshot preserved."); await renderLeaderboard(); }
      catch (error) { toast(error.message); }
    };
    content.querySelectorAll("[data-lb-save]").forEach(button => button.addEventListener("click", async () => {
      const card = button.closest("[data-lb-member]");
      const rankText = card.querySelector("[data-lb-rank]").value.trim();
      try {
        await api(`/leaderboard/members/${encodeURIComponent(card.dataset.lbMember)}`, { method: "PATCH", body: {
          firstName: card.querySelector("[data-lb-first]").value.trim(),
          lastName: card.querySelector("[data-lb-last]").value.trim(),
          visible: card.querySelector("[data-lb-visible]").checked,
          featured: card.querySelector("[data-lb-featured]").checked,
          showWithdrawals: card.querySelector("[data-lb-withdrawals]").checked,
          manualRank: rankText ? Number(rankText) : null
        } });
        toast("Member ranking settings saved."); await renderLeaderboard();
      } catch (error) { toast(error.message); }
    }));
    content.querySelectorAll(".lb-adjust-form").forEach(form => form.addEventListener("submit", async event => {
      event.preventDefault();
      const card = form.closest("[data-lb-member]");
      const formData = new FormData(form);
      const amount = String(formData.get("amount") || "");
      if (!window.confirm(`Confirm ${formData.get("direction")} of $${amount} to ${card.querySelector("h3").textContent}?`)) return;
      const idempotencyKey = form.dataset.idempotencyKey || (form.dataset.idempotencyKey = crypto.randomUUID());
      try {
        const result = await api(`/leaderboard/members/${encodeURIComponent(card.dataset.lbMember)}/wallet-adjustments`, { method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body: { category: formData.get("category"), direction: formData.get("direction"), amount, reason: formData.get("reason"), idempotencyKey } });
        delete form.dataset.idempotencyKey;
        toast(`Updated balance: ${money(Math.round(result.adjustment.newBalance * 100))}`); await renderLeaderboard();
      } catch (error) { toast(error.message); }
    }));
    content.querySelectorAll("[data-lb-history]").forEach(button => button.addEventListener("click", async () => {
      const card = button.closest("[data-lb-member]");
      const target = card.querySelector("[data-lb-history-content]");
      target.textContent = "Loading financial history…";
      try {
        const [history, financial] = await Promise.all([
          api(`/leaderboard/members/${encodeURIComponent(card.dataset.lbMember)}/history?limit=20`),
          api(`/leaderboard/members/${encodeURIComponent(card.dataset.lbMember)}/financial-summary`)
        ]);
        const walletRows = Object.entries(financial.financial.wallets).map(([key, wallet]) => `<div class="lb-history-row"><strong>${esc(key)} wallet</strong><span>Available ${money(wallet.availableBalanceCents)} · Earnings ${money(wallet.totalEarningsCents)} · Withdrawn ${money(wallet.totalWithdrawalsCents)}</span></div>`).join("");
        const withdrawalRows = financial.financial.withdrawalHistory.map(row => `<div class="lb-history-row"><strong>${esc(row.category)} withdrawal · ${esc(row.status)}</strong><span>${money(Math.round(row.amount * 100))}</span><small>${date(row.createdAt)}</small></div>`).join("");
        const transactionRows = (history.data || []).map(row => `<div class="lb-history-row"><strong>${esc(row.category)} · ${esc(row.type)}</strong><span>${money(row.amountCents)} ${esc(row.direction || "")}</span><small>${esc(row.reason)} · ${esc(row.performedBy)} · ${date(row.createdAt)}</small></div>`).join("");
        target.innerHTML = `<h4>Wallet balances</h4>${walletRows}<h4>Withdrawal history</h4>${withdrawalRows || `<p class="muted">No withdrawal records.</p>`}<h4>Ledger history</h4>${transactionRows || `<p class="muted">No wallet transactions recorded.</p>`}`;
      } catch (error) { target.textContent = error.message; }
    }));
    content.querySelectorAll("[data-lb-picture]").forEach(input => input.addEventListener("change", async () => {
      const file = input.files?.[0]; if (!file) return;
      const memberId = input.closest("[data-lb-member]").dataset.lbMember;
      try {
        const signed = await api(`/leaderboard/members/${encodeURIComponent(memberId)}/picture/signature`, { method: "POST", body: { size: file.size, originalName: file.name, type: file.type } });
        const uploadData = new FormData(); Object.entries(signed.params).forEach(([key, value]) => uploadData.append(key, String(value)));
        uploadData.append("api_key", signed.apiKey); uploadData.append("signature", signed.signature); uploadData.append("file", file);
        const uploadResponse = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(signed.cloudName)}/image/upload`, { method: "POST", body: uploadData });
        const uploaded = await uploadResponse.json(); if (!uploadResponse.ok || !uploaded.public_id) throw new Error("Profile-picture upload failed.");
        await api(`/leaderboard/members/${encodeURIComponent(memberId)}/picture/complete`, { method: "POST", body: { publicId: uploaded.public_id } });
        toast("Member profile picture updated."); await renderLeaderboard();
      } catch (error) { toast(error.message); input.value = ""; }
    }));
    content.querySelectorAll("[data-lb-snapshot]").forEach(button => button.addEventListener("click", async () => {
      try {
        const result = await api(`/leaderboard/snapshots/${encodeURIComponent(button.dataset.lbSnapshot)}`);
        const names = (result.snapshot.entries || []).map(row => `${row.position}. ${row.fullName} — ${number(row.totalPoints)} points`).join("\n");
        window.alert(names || "This ranking snapshot has no entries.");
      } catch (error) { toast(error.message); }
    }));
  }

  function openMemberStatusModal(memberId, status, memberName, refresh) {
    const suspending = status === "suspended";
    const statusDescription = suspending
      ? "This blocks sign-in and invalidates existing sessions for"
      : "This restores sign-in access for";
    openModal(
      suspending ? "Suspend member account" : "Reactivate member account",
      `<p class="muted">${suspending ? "This blocks sign-in and invalidates existing sessions for" : "This restores sign-in access for"} <strong>${esc(memberName)}</strong>.</p><p class="muted">Account access and membership are separate. This action does not grant, renew, cancel, or otherwise change membership.</p><div class="form-stack"><label for="memberStatusReason">Reason (5–500 characters)</label><textarea id="memberStatusReason" minlength="5" maxlength="500" required></textarea><p class="form-message" role="status"></p><small class="muted">This action is recorded in Founder HQ audit history.</small></div>`,
      suspending ? "Suspend account" : "Reactivate account",
      async node => {
        const reason = node.querySelector("#memberStatusReason").value.trim();
        if (reason.length < 5 || reason.length > 500) throw new Error("Provide a reason between 5 and 500 characters.");
        if (!confirm(`${suspending ? "Suspend" : "Reactivate"} ${memberName}'s account?`)) throw new Error("Action cancelled.");
        await api(`/users/${encodeURIComponent(memberId)}/status`, { method: "PATCH", body: { status, reason } });
        toast(suspending ? "Member account suspended." : "Member account reactivated.");
        await refresh();
      }
    );
  }

  async function renderMember(id) {
    content.innerHTML = `<div class="loading-state">Loading member profile…</div>`;
    const result = await api(`/users/${encodeURIComponent(id)}`);
    const member = result.member;
    const detailRows = `<div class="member-profile-summary">${memberAvatar(member)}<div><strong>${esc(name(member))}</strong><span>@${esc(member.username)}</span></div></div><div class="profile-grid">
      <div class="profile-item"><small>Account status</small><strong>${badge(member.status)}</strong></div><div class="profile-item"><small>Username</small><strong>@${esc(member.username)}</strong></div>
      <div class="profile-item"><small>Email</small><strong>${esc(member.email)}</strong></div><div class="profile-item"><small>Phone</small><strong>${esc(member.phone || "—")}</strong></div>
      <div class="profile-item"><small>Registration date</small><strong>${date(member.registeredAt)}</strong></div><div class="profile-item"><small>Last login</small><strong>${date(member.lastLoginAt)}</strong></div>
      <div class="profile-item"><small>Selected service</small><strong>${esc(member.selectedService || "—")}</strong></div><div class="profile-item"><small>Upline</small><strong>${esc(member.upline?.username || "None")}</strong></div>
      <div class="profile-item"><small>Available minutes</small><strong>${number(member.minutes.availableMinutes)}</strong></div><div class="profile-item"><small>Minutes purchased / spent</small><strong>${number(member.minutes.totalPurchasedMinutes)} / ${number(member.minutes.totalSpentMinutes)}</strong></div>
      <div class="profile-item"><small>Downline members</small><strong>${number(member.downlines.length)}</strong></div><div class="profile-item"><small>Membership records</small><strong>${number(member.memberships.length)}</strong></div>
      </div>`;
    const jobCounts = Object.entries(member.jobRecords).map(([key, count]) => `<div class="profile-item"><small>${esc(key.replaceAll(/([A-Z])/g, " $1"))}</small><strong>${number(count)}</strong></div>`).join("");
    const events = member.founderActions.map(event => `<div class="event-line"><strong>${esc(event.action)}</strong><small>${esc(event.reason)} · ${date(event.createdAt)}</small></div>`).join("") || `<div class="empty-state">No Founder HQ actions on this member.</div>`;
    const nextStatus = member.status === "active" ? "suspended" : "active";
    const statusLabel = nextStatus === "active" ? "Reactivate account" : "Suspend account";
    content.innerHTML = `${pageHead(esc(member.firstName + " " + member.lastName), `Member profile · @${esc(member.username)}`, `<button class="button" id="changeMemberStatus" data-status="${nextStatus}">${statusLabel}</button><button class="button" id="backMembers">← Directory</button>`)}
      ${panel("Account profile", detailRows)}${panel("Recorded work activity", `<div class="profile-grid">${jobCounts}</div>`, "Submission/application counts across services")}
      ${panel("Referral relationships", `<div class="toolbar"><p class="muted">Current upline: <strong>${esc(member.upline?.username || "None")}</strong> · Downline count: <strong>${number(member.downlines.length)}</strong></p><button class="button button-small button-primary" id="changeMemberUpline">Change upline</button></div>${table(["Downline member", "Username", "Registered"], member.downlines.map(user => `<tr><td>${esc(name(user))}</td><td>@${esc(user.username)}</td><td>${date(user.createdAt)}</td></tr>`).join(""), "No downline members.")}`)}
      ${panel("Founder HQ action history", events)}`;
    watchMemberAvatarImages();
    $("#backMembers").onclick = () => renderMembers().catch(showError);
    $("#changeMemberStatus").onclick = event => {
      openMemberStatusModal(member.id, event.currentTarget.dataset.status, `${member.firstName} ${member.lastName}`, () => renderMember(id));
    };
    $("#changeMemberUpline").onclick = async () => {
      try {
        const result = await api("/uplines");
        openUplineModal(member.id, `${member.firstName} ${member.lastName}`, result.data, () => renderMember(id), member.upline || null);
      } catch (error) {
        showError(error);
      }
    };
  }

  async function renderMinutes() {
    const result = await api(`/minutes?page=${state.minutesPage}&limit=20`);
    const rows = result.data.map(row => `<tr><td><span class="strong">${esc(name(row.userId))}</span><span class="subline">@${esc(row.userId?.username || "—")}</span></td><td>${number(row.availableMinutes)}</td><td>${number(row.totalPurchasedMinutes)}</td><td>${number(row.totalSpentMinutes)}</td><td><button class="inline-link" data-minute-history="${esc(row.userId?._id || "")}">History</button></td><td><button class="button button-small button-primary" data-adjust="${esc(row.userId?._id || "")}" data-name="${esc(name(row.userId))}">Adjust</button></td></tr>`).join("");
    content.innerHTML = `${pageHead("Minute intelligence", "Transcription minute balances and adjustment history. Every balance change requires a reason and confirmation.")}
      <div class="metric-grid"><article class="metric-card"><div class="metric-top">Available minutes</div><div class="metric-value">${number(result.totals.available)}</div></article><article class="metric-card"><div class="metric-top">Purchased</div><div class="metric-value">${number(result.totals.purchased)}</div></article><article class="metric-card"><div class="metric-top">Consumed</div><div class="metric-value">${number(result.totals.spent)}</div></article><article class="metric-card"><div class="metric-top">Wallet records</div><div class="metric-value">${number(result.pagination.total)}</div></article></div>
      ${panel("Member minute balances", table(["Member", "Available", "Purchased", "Spent", "History", "Action"], rows, "No existing minute wallets found.") + pagination(result.pagination.page, result.pagination.pages, "minutes"))}`;
    content.querySelectorAll("[data-adjust]").forEach(button => button.onclick = () => openMinuteModal(button.dataset.adjust, button.dataset.name));
    content.querySelectorAll("[data-minute-history]").forEach(button => button.onclick = () => showMinuteHistory(button.dataset.minuteHistory));
  }

  function openModal(title, body, submitLabel, submit) {
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.innerHTML = `<section class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="modal-head"><h2>${esc(title)}</h2><button class="modal-close" aria-label="Close">×</button></div>${body}<div class="toolbar" style="justify-content:flex-end;margin:14px 0 0"><button class="button" data-cancel>Cancel</button><button class="button button-primary" data-submit>${esc(submitLabel)}</button></div></section>`;
    document.body.append(backdrop);
    const close = () => backdrop.remove();
    backdrop.querySelector(".modal-close").onclick = close;
    backdrop.querySelector("[data-cancel]").onclick = close;
    backdrop.addEventListener("click", event => { if (event.target === backdrop) close(); });
    backdrop.querySelector("[data-submit]").onclick = async event => {
      const button = event.currentTarget;
      button.disabled = true;
      try { await submit(backdrop); close(); }
      catch (error) { const message = backdrop.querySelector(".form-message"); if (message) { message.textContent = error.message; message.classList.add("error"); } else toast(error.message); button.disabled = false; }
    };
    return backdrop;
  }

  function openMinuteModal(userId, memberName) {
    const modal = openModal("Adjust transcription minutes", `<p class="muted">Member: <strong>${esc(memberName)}</strong>. The new value and reason will be recorded in Founder audit history.</p><div class="form-stack"><label for="minuteDirection">Adjustment</label><select id="minuteDirection"><option value="credit">Add minutes</option><option value="debit">Deduct minutes</option></select><label for="minuteAmount">Whole-minute amount</label><input id="minuteAmount" type="number" min="1" max="1000000" step="1" required><label for="minuteReason">Reason (at least 8 characters)</label><textarea id="minuteReason" minlength="8" maxlength="1000" required></textarea><p class="form-message" role="status"></p></div>`, "Confirm adjustment", async node => {
      const amount = Number(node.querySelector("#minuteAmount").value);
      const direction = node.querySelector("#minuteDirection").value;
      const reason = node.querySelector("#minuteReason").value.trim();
      if (!Number.isSafeInteger(amount) || amount < 1 || reason.length < 8) throw new Error("Enter a valid whole-minute amount and a reason of at least 8 characters.");
      if (!confirm(`${direction === "credit" ? "Add" : "Deduct"} ${amount.toLocaleString()} minutes for ${memberName}? This creates an auditable balance change.`)) throw new Error("Adjustment cancelled.");
      await api(`/minutes/${encodeURIComponent(userId)}/adjust`, { method: "POST", body: { amount, direction, reason } });
      toast("Minute adjustment recorded.");
      await renderMinutes();
    });
    modal.querySelector("#minuteAmount").focus();
  }

  async function showMinuteHistory(userId) {
    const result = await api(`/minutes/${encodeURIComponent(userId)}/history`);
    const records = result.adjustments.map(item => `<div class="event-line"><strong>${esc(item.action)}</strong><small>${esc(item.reason)} · ${number(item.before?.availableMinutes)} → ${number(item.after?.availableMinutes)} · ${date(item.createdAt)}</small></div>`).join("");
    const transactions = result.transactions.map(item => `<tr><td>${esc(item.type)}</td><td>${number(item.minutes)}</td><td>${esc(item.description || "—")}</td><td>${date(item.createdAt)}</td></tr>`).join("");
    openModal("Minute adjustment history", `${records || `<p class="empty-state">No Founder adjustments recorded.</p>`}${table(["Type", "Minutes", "Description", "Date"], transactions, "No minute transactions recorded.")}`, "Close", async node => node.remove());
  }

  async function renderReferrals() {
    const result = await api(`/uplines?q=${encodeURIComponent(state.referralQuery || "")}`);
    const rows = result.data.map(member => `<tr><td><span class="strong">${esc(member.name)}</span><span class="subline">@${esc(member.username)}</span></td><td>${esc(member.upline?.username || "—")}</td><td>${number(member.downlineCount)}</td><td>${date(member.registeredAt)}</td><td><button class="button button-small" data-change-upline="${esc(member.id)}" data-name="${esc(member.name)}">Change upline</button></td></tr>`).join("");
    content.innerHTML = `${pageHead("Referral network", "Inspect current referral relationships and change a member’s upline with preserved history.")}${panel("Member relationships", `<div class="toolbar"><input id="referralSearch" type="search" placeholder="Search members or uplines" value="${esc(state.referralQuery || "")}"><button class="button button-primary" id="referralApply">Search</button></div>${table(["Member", "Current upline", "Direct downline", "Registered", "Action"], rows, "No referral relationships found.")}`, `${number(result.data.length)} records · maximum 500`)}`;
    $("#referralApply").onclick = () => { state.referralQuery = $("#referralSearch").value.trim(); render().catch(showError); };
    content.querySelectorAll("[data-change-upline]").forEach(button => button.onclick = () => {
      const member = result.data.find(item => item.id === button.dataset.changeUpline);
      openUplineModal(button.dataset.changeUpline, button.dataset.name, result.data, renderReferrals, member?.upline || null);
    });
  }

  function openUplineModal(memberId, memberName, members, onComplete = renderReferrals, currentUpline = null) {
    const currentUplineId = currentUpline?._id || currentUpline?.id || null;
    const candidates = [...members];
    if (currentUplineId && !candidates.some(member => String(member.id) === String(currentUplineId))) {
      if (currentUpline) {
        candidates.push({
          id: String(currentUpline._id || currentUpline.id),
          name: [currentUpline.firstName, currentUpline.lastName].filter(Boolean).join(" ") || currentUpline.username || "Current upline",
          username: currentUpline.username || ""
        });
      }
    }
    const options = candidates.filter(member => member.id !== memberId).map(member => `<option value="${esc(member.id)}" ${String(member.id) === String(currentUplineId || "") ? "selected" : ""}>${esc(member.name)} (@${esc(member.username)})</option>`).join("");
    const modal = openModal("Change member upline", `<p class="muted">Member: <strong>${esc(memberName)}</strong>. Referral history is preserved.</p><div class="form-stack"><label for="newUpline">New upline</label><select id="newUpline"><option value="">No upline</option>${options}</select><p class="form-message" role="status"></p><small class="muted">Only the currently loaded 500 members can be selected here.</small></div>`, "Confirm change", async node => {
      const uplineId = node.querySelector("#newUpline").value || null;
      if (!confirm(`Change the referral sponsor for ${memberName}?`)) throw new Error("Change cancelled.");
      await api(`/uplines/${encodeURIComponent(memberId)}`, { method: "POST", body: { uplineId } });
      toast("Upline change recorded in referral history.");
      await onComplete();
    });
    modal.querySelector("#newUpline").focus();
  }

  async function renderWallets() {
    const result = await api("/wallets");
    const rows = result.data.map(wallet => `<tr><td><span class="strong">${esc(wallet.service)}</span></td><td>${wallet.currency}</td><td>${money(wallet.availableCents)}</td><td>${money(wallet.pendingCents)}</td><td>${number(wallet.walletCount)}</td><td>${badge("read only")}</td></tr>`).join("");
    const total = result.data.reduce((sum, wallet) => sum + wallet.availableCents, 0);
    content.innerHTML = `${pageHead("Financial observatory", "Canonical wallet balances across supported wallet collections. This module is strictly read-only.")}
      <div class="read-only-banner"><strong>READ ONLY:</strong> Founder HQ does not expose wallet balance, payment, deposit, withdrawal, or transfer mutation operations.</div>
      <div class="metric-grid"><article class="metric-card"><div class="metric-top">Aggregate available</div><div class="metric-value">${money(total)}</div><div class="metric-foot">Summed across listed USD wallets</div></article><article class="metric-card"><div class="metric-top">Wallet collections</div><div class="metric-value">${number(result.data.length)}</div><div class="metric-foot">Zero is shown for absent records</div></article></div>
      ${panel("Wallet balances by service", table(["Wallet", "Currency", "Available", "Reserved / pending", "Wallet count", "Permission"], rows, "No wallets recorded."))}
      ${panel("Inspect a member ledger", `<p class="muted">Enter a member’s canonical ID to view recent ledger records across supported money wallets.</p><div class="toolbar"><input id="walletMemberId" placeholder="Member ID"><button id="walletHistory" class="button button-primary">View transactions</button></div><div id="walletTransactions"></div>`, "Read only")}`;
    $("#walletHistory").onclick = async () => {
      try {
        const id = $("#walletMemberId").value.trim();
        const history = await api(`/wallets/${encodeURIComponent(id)}/transactions`);
        $("#walletTransactions").innerHTML = table(["Service", "Type", "Status", "Amount", "Reference", "Date"], history.transactions.map(item => `<tr><td>${esc(item.service)}</td><td>${esc(item.type)}</td><td>${badge(item.status)}</td><td>${money(item.amountCents)}</td><td>${esc(item.reference || "—")}</td><td>${date(item.createdAt)}</td></tr>`).join(""), "No ledger records for that member.");
      } catch (error) { $("#walletTransactions").innerHTML = `<div class="error-state">${esc(error.message)}</div>`; }
    };
  }

  function transferDeviceLabel(device) {
    if (!device) return "Device details unavailable";
    return [device.deviceLabel, device.manufacturer, device.deviceModel, device.platform, device.browser]
      .filter(Boolean).join(" · ") || "Unlabeled browser";
  }

  async function renderDeviceTransfers() {
    const result = await api("/device-transfers");
    const requests = Array.isArray(result.requests) ? result.requests : [];
    const cards = requests.map(transfer => {
      const user = transfer.userId || {};
      const oldDevice = transfer.oldDeviceId || {};
      const proposedDevice = transfer.proposedDeviceId || {};
      return `<article class="announcement-card transfer-card">
        <div class="panel-head"><div><h3>${esc(name(user))}</h3><small>${esc(user.email || user.username || "Account details unavailable")} · Requested ${date(transfer.firstRequestedAt || transfer.createdAt)}</small></div>${badge("pending")}</div>
        <div class="transfer-details"><div><small>Current device</small><strong>${esc(transferDeviceLabel(oldDevice))}</strong><span>${esc(oldDevice.lastKnownIp || "IP unavailable")} · Last seen ${date(oldDevice.lastSeenAt)}</span></div><div><small>Proposed device</small><strong>${esc(transferDeviceLabel(proposedDevice))}</strong><span>${esc(transfer.requestIp || "IP unavailable")} · ${number(transfer.requestCount)} request(s)</span></div></div>
        <div class="transfer-actions"><button class="button button-primary" type="button" data-transfer-action="approve" data-transfer-id="${esc(transfer._id)}">Approve</button><button class="button" type="button" data-transfer-action="reject" data-transfer-id="${esc(transfer._id)}">Reject</button></div>
      </article>`;
    }).join("");
    content.innerHTML = `${pageHead("Device transfers", "Review pending browser/device transfer requests. Approve or reject directly; Founder identity, review time, account, and device details are recorded automatically.", `<button class="button" id="transferRefresh" type="button">Refresh</button>`)}
      ${panel("Pending requests", cards || `<div class="empty-state">There are no pending device transfer requests.</div>`, `${number(requests.length)} pending`)}`;
    $("#transferRefresh").onclick = () => render().catch(showError);
    content.querySelectorAll("[data-transfer-action]").forEach(button => button.addEventListener("click", async () => {
      if (button.disabled) return;
      const { transferAction, transferId } = button.dataset;
      button.disabled = true;
      const sibling = button.parentElement.querySelector(`[data-transfer-action]:not([data-transfer-action="${transferAction}"])`);
      if (sibling) sibling.disabled = true;
      try {
        await api(`/device-transfers/${encodeURIComponent(transferId)}/${transferAction}`, { method: "POST", body: {} });
        toast(`Device transfer ${transferAction === "approve" ? "approved" : "rejected"}.`);
        await renderDeviceTransfers();
      } catch (error) {
        toast(error.message);
        button.disabled = false;
        if (sibling) sibling.disabled = false;
      }
    }));
  }

  async function renderJobs() {
    const params = new URLSearchParams({ page: state.jobsPage, limit: 20, service: state.jobsService, status: state.jobsStatus });
    const [result, rotation] = await Promise.all([
      api(`/jobs?${params}`),
      api("/transcription/rotation-worker")
    ]);
    const rows = result.data.map(job => `<tr><td><span class="strong">${esc(job.title)}</span><span class="subline">${esc(job.id)}</span></td><td>${esc(job.service.replaceAll("-", " "))}</td><td>${badge(job.status)}</td><td>${esc(name(job.assignedMember))}</td><td>${number(job.submissionCount)}</td><td>${date(job.deadline)}</td><td>${date(job.createdAt)}</td></tr>`).join("");
    content.innerHTML = `${pageHead("Global work monitor", "Monitor transcription, academic writing, note-taking, and data entry records; manage transcription job rotation.")}
      ${panel("Transcription worker rotation", `<div class="toolbar"><span>${rotation.enabled ? badge("active") : badge("inactive")} ${rotation.enabled ? "Eligible transcription jobs rotate automatically." : "Automatic transcription job rotation is paused."}</span><button class="button ${rotation.enabled ? "" : "button-primary"}" id="rotationWorkerToggle" type="button">${rotation.enabled ? "Deactivate rotation" : "Activate rotation"}</button></div><p class="muted">Deactivating rotation restores eligible jobs currently archived by rotation.</p>`, "Founder control")}
      ${panel("Jobs and submissions", `<div class="toolbar"><select id="jobService"><option value="">All services</option>${["transcription", "academic-writing", "note-taking", "data-entry"].map(service => `<option value="${service}" ${state.jobsService === service ? "selected" : ""}>${service.replaceAll("-", " ")}</option>`).join("")}</select><input id="jobStatus" placeholder="Exact workflow status" value="${esc(state.jobsStatus)}"><button class="button button-primary" id="jobApply">Apply filters</button><button class="button" id="jobRefresh">Refresh</button></div>${table(["Job", "Service", "Status", "Assigned member", "Submissions", "Deadline", "Uploaded"], rows, "No jobs match these filters.")}${pagination(result.pagination.page, result.pagination.pages, "jobs")}`, `${number(result.pagination.total)} records`)}`;
    $("#rotationWorkerToggle").onclick = async event => {
      const button = event.currentTarget;
      if (button.disabled) return;
      const nextEnabled = !rotation.enabled;
      const confirmation = nextEnabled
        ? "Activate automatic transcription job rotation?"
        : "Deactivate rotation and restore eligible jobs archived by rotation?";
      if (!window.confirm(confirmation)) return;
      button.disabled = true;
      try {
        const updated = await api("/transcription/rotation-worker", { method: "PUT", body: { enabled: nextEnabled } });
        toast(updated.message || "Transcription rotation setting saved.");
        await renderJobs();
      } catch (error) {
        toast(error.message);
        button.disabled = false;
      }
    };
    $("#jobApply").onclick = () => { state.jobsService = $("#jobService").value; state.jobsStatus = $("#jobStatus").value.trim(); state.jobsPage = 1; render().catch(showError); };
    $("#jobRefresh").onclick = () => render().catch(showError);
  }

  function archiveCountdown(value) {
    if (!value) return "—";
    const remaining = new Date(value).getTime() - Date.now();
    if (remaining <= 0) return "Due";
    const minutes = Math.floor(remaining / 60000);
    if (minutes < 60) return `${minutes}m remaining`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ${minutes % 60}m remaining`;
    return `${Math.floor(hours / 24)}d ${hours % 24}h remaining`;
  }

  async function renderJobAvailability() {
    const params = new URLSearchParams({ page: state.jobAvailabilityPage, limit: 20, archiveStatus: state.jobAvailabilityStatus, service: state.jobAvailabilityService, category: state.jobAvailabilityCategory, source: state.jobAvailabilitySource, search: state.jobAvailabilitySearch });
    const [statsResult, configResult, jobsResult, historyResult] = await Promise.all([api("/job-availability/stats"), api("/job-availability/config"), api(`/job-availability/jobs?${params}`), api("/job-availability/history?limit=12")]);
    const stats = statsResult.stats;
    const config = configResult.config || { globalDefaultDurationMinutes: 1440, categoryDurations: [] };
    const statCards = [["Total jobs", stats.totalJobs, "all persisted job records"], ["Available now", stats.availableJobs, "visible to members"], ["Archived", stats.archivedJobs, "preserved, not deleted"], ["Expiring soon", stats.expiringSoon, "within the next 24 hours"], ["Manual archives", stats.manuallyArchived, "Founder actions"], ["Automatic archives", stats.automaticallyArchived, "deadline worker"], ["Restored today", stats.restoredToday, "archive history events"]].map(([title, value, foot]) => `<article class="metric-card"><div class="metric-top">${esc(title)}</div><div class="metric-value">${number(value)}</div><div class="metric-foot">${esc(foot)}</div></article>`).join("");
    const rows = jobsResult.jobs.map(job => `<tr><td><span class="strong">${esc(job.title)}</span><span class="subline">${esc(job.service)} · ${esc(job.category)}</span></td><td>${badge(job.status)}<span class="subline">${badge(job.archiveStatus)}</span></td><td>${date(job.publishedAt)}</td><td>${date(job.archiveAt)}<span class="subline">${esc(archiveCountdown(job.archiveAt))}</span></td><td>${job.archiveSource ? badge(job.archiveSource) : "—"}</td><td><div class="table-actions">${job.archiveStatus === "archived" ? `<button class="button button-small button-primary" data-archive-action="restore" data-service="${esc(job.service)}" data-id="${esc(job.id)}">Restore</button>` : `<button class="button button-small" data-archive-action="archive" data-service="${esc(job.service)}" data-id="${esc(job.id)}">Archive</button>`}<button class="button button-small" data-archive-action="deadline" data-service="${esc(job.service)}" data-id="${esc(job.id)}" data-deadline="${esc(job.archiveAt || "")}">Deadline</button></div></td></tr>`).join("");
    const historyRows = historyResult.events.map(event => `<tr><td>${date(event.createdAt)}</td><td>${esc(event.jobType)}</td><td>${esc(event.eventType)}</td><td>${badge(event.source)}</td><td>${esc(event.reason || "—")}</td><td>${esc(event.actorUserId?.username || "System")}</td></tr>`).join("");
    const categoryRows = (config.categoryDurations || []).map((rule, index) => `<tr><td>${esc(rule.service)}</td><td>${esc(rule.category)}</td><td>${number(rule.durationMinutes)} minutes</td><td><button class="button button-small" data-remove-rule="${index}">Remove</button></td></tr>`).join("");
    content.innerHTML = `${pageHead("Job availability & archive management", "Live MongoDB-backed visibility, deadlines, archive controls, and immutable event history.")}<div class="metric-grid job-archive-metrics">${statCards}</div>${panel("Duration configuration", `<form id="archiveConfigForm" class="archive-config-form"><label>Global default duration (minutes)<input id="globalArchiveDuration" type="number" min="1" max="525600" required value="${esc(config.globalDefaultDurationMinutes)}"></label><button class="button button-primary" type="submit">Save global duration</button></form><div class="toolbar"><select id="ruleService"><option value="">Service</option>${["academic-writing", "data-entry", "note-taking", "transcription"].map(service => `<option value="${service}">${service}</option>`).join("")}</select><input id="ruleCategory" placeholder="Category (e.g. research)"><input id="ruleDuration" type="number" min="1" max="525600" placeholder="Minutes"><button class="button" id="addArchiveRule" type="button">Add category rule</button></div>${table(["Service", "Category", "Duration", "Action"], categoryRows, "No category overrides configured.")}`, "Presets: 15m · 30m · 45m · 1h · 2h · 6h · 12h · 24h · 48h · 7d; custom whole-minute durations are supported.")}${panel("Jobs", `<div class="toolbar"><select id="availabilityStatus"><option value="">All archive states</option><option value="active" ${state.jobAvailabilityStatus === "active" ? "selected" : ""}>Active</option><option value="archived" ${state.jobAvailabilityStatus === "archived" ? "selected" : ""}>Archived</option></select><select id="availabilityService"><option value="">All services</option>${["academic-writing", "data-entry", "note-taking", "transcription"].map(service => `<option value="${service}" ${state.jobAvailabilityService === service ? "selected" : ""}>${service}</option>`).join("")}</select><input id="availabilityCategory" placeholder="Category" value="${esc(state.jobAvailabilityCategory)}"><select id="availabilitySource"><option value="">Any archive source</option><option value="manual" ${state.jobAvailabilitySource === "manual" ? "selected" : ""}>Manual</option><option value="automatic" ${state.jobAvailabilitySource === "automatic" ? "selected" : ""}>Automatic</option></select><input id="availabilitySearch" type="search" placeholder="Search title" value="${esc(state.jobAvailabilitySearch)}"><button class="button button-primary" id="availabilityApply">Apply</button></div>${table(["Job", "Workflow", "Published", "Archive deadline", "Source", "Actions"], rows, "No jobs match these filters.")}${pagination(jobsResult.pagination.page, jobsResult.pagination.pages, "jobAvailability")}`, `${number(jobsResult.pagination.total)} persisted records`)}${panel("Archive history", table(["When", "Service", "Event", "Source", "Reason", "Actor"], historyRows, "No archive events recorded."), "Immutable archive event history")}`;
    $("#archiveConfigForm").onsubmit = async event => { event.preventDefault(); try { await api("/job-availability/config", { method: "PUT", body: { globalDefaultDurationMinutes: Number($("#globalArchiveDuration").value), categoryDurations: config.categoryDurations || [] } }); toast("Global archive duration saved."); await renderJobAvailability(); } catch (error) { toast(error.message); } };
    $("#addArchiveRule").onclick = async () => { const service = $("#ruleService").value; const category = $("#ruleCategory").value.trim(); const durationMinutes = Number($("#ruleDuration").value); if (!service || !category || !Number.isSafeInteger(durationMinutes) || durationMinutes < 1) return toast("Choose a service, category, and whole-minute duration."); try { await api("/job-availability/config", { method: "PUT", body: { globalDefaultDurationMinutes: Number(config.globalDefaultDurationMinutes), categoryDurations: [...(config.categoryDurations || []), { service, category, durationMinutes }] } }); toast("Category archive duration saved."); await renderJobAvailability(); } catch (error) { toast(error.message); } };
    content.querySelectorAll("[data-remove-rule]").forEach(button => button.onclick = async () => { const rules = (config.categoryDurations || []).filter((_rule, index) => index !== Number(button.dataset.removeRule)); try { await api("/job-availability/config", { method: "PUT", body: { globalDefaultDurationMinutes: Number(config.globalDefaultDurationMinutes), categoryDurations: rules } }); toast("Category rule removed."); await renderJobAvailability(); } catch (error) { toast(error.message); } });
    content.querySelectorAll("[data-archive-action]").forEach(button => button.onclick = async () => { const action = button.dataset.archiveAction; const service = button.dataset.service; const id = button.dataset.id; try { if (action === "deadline") { const value = window.prompt("Enter a new future archive deadline in ISO format:", button.dataset.deadline || ""); if (!value) return; await api(`/job-availability/${encodeURIComponent(service)}/${encodeURIComponent(id)}/deadline`, { method: "PATCH", body: { archiveAt: value } }); } else if (action === "archive") { if (!window.confirm("Archive this unassigned public job?")) return; await api(`/job-availability/${encodeURIComponent(service)}/${encodeURIComponent(id)}/archive`, { method: "POST", body: { reason: "Archived by Founder from Job Availability HQ." } }); } else { const duration = window.prompt("Restore duration in minutes (blank keeps the previous duration):", ""); const body = { reason: "Restored by Founder from Job Availability HQ." }; if (duration) body.durationMinutes = Number(duration); await api(`/job-availability/${encodeURIComponent(service)}/${encodeURIComponent(id)}/unarchive`, { method: "POST", body }); } toast("Job availability updated."); await renderJobAvailability(); } catch (error) { toast(error.message); } });
    $("#availabilityApply").onclick = () => { state.jobAvailabilityStatus = $("#availabilityStatus").value; state.jobAvailabilityService = $("#availabilityService").value; state.jobAvailabilityCategory = $("#availabilityCategory").value.trim(); state.jobAvailabilitySource = $("#availabilitySource").value; state.jobAvailabilitySearch = $("#availabilitySearch").value.trim(); state.jobAvailabilityPage = 1; renderJobAvailability().catch(showError); };
  }

  async function renderActivity() {
    const params = new URLSearchParams({ page: state.activityPage, limit: 30, q: state.activityQuery });
    const [result, sessionResult] = await Promise.all([api(`/activities?${params}`), api("/security/sessions")]);
    const rows = result.data.map(event => `<tr><td>${badge(event.category)}</td><td><span class="strong">${esc(event.action)}</span><span class="subline">${esc(event.description || "")}</span></td><td>${esc(name(event.actor))}</td><td>${esc(event.target ? name(event.target) : "—")}</td><td>${date(event.createdAt)}</td></tr>`).join("");
    const sessions = sessionResult.sessions.map(session => `<tr><td>${date(session.createdAt)}</td><td>${date(session.lastSeenAt)}</td><td>${date(session.expiresAt)}</td><td>${session.revokedAt ? `${badge("revoked")}<span class="subline">${esc(session.revokedReason)}</span>` : badge(new Date(session.expiresAt) > new Date() ? "active" : "expired")}</td><td>${esc(session.ipAddress || "—")}</td><td title="${esc(session.userAgent || "")}">${esc((session.userAgent || "—").slice(0, 48))}</td></tr>`).join("");
    content.innerHTML = `${pageHead("Activity & audit", "Chronological security events and Founder HQ action records from persisted audit collections.")}
      ${panel("Founder session history", table(["Started", "Last active", "Expires", "State", "IP address", "Browser"], sessions, "No Founder sessions recorded."), `${number(sessionResult.sessions.length)} latest sessions`)}
      ${panel("Event timeline", `<div class="toolbar"><input id="activitySearch" type="search" placeholder="Search actions and descriptions" value="${esc(state.activityQuery)}"><button class="button button-primary" id="activityApply">Search</button><button class="button" id="activityRefresh">Refresh</button></div>${table(["Category", "Event", "Actor", "Target", "Timestamp"], rows, "No events are available for this filter.")}${pagination(result.pagination.page, result.pagination.pages, "activity")}`, `${number(result.pagination.total)} events`)}`;
    $("#activityApply").onclick = () => { state.activityQuery = $("#activitySearch").value.trim(); state.activityPage = 1; render().catch(showError); };
    $("#activityRefresh").onclick = () => render().catch(showError);
  }

  async function renderAnnouncements() {
    const result = await api("/announcements");
    const cards = result.data.map(item => `<article class="announcement-card"><div class="panel-head"><h3>${esc(item.title)}</h3>${badge(item.status)}</div><p>${esc(item.message)}</p><small>Starts ${date(item.startsAt)} · Created ${date(item.createdAt)} · By ${esc(item.createdBy?.username || "Founder")}</small></article>`).join("");
    content.innerHTML = `${pageHead("Founder announcements", "Create a company announcement or review the existing platform announcement archive.", `<button class="button button-primary" id="newAnnouncement">＋ New announcement</button>`)}
      ${panel("Announcement archive", cards || `<div class="empty-state">No announcements recorded yet.</div>`, `${number(result.data.length)} latest records`)}`;
    $("#newAnnouncement").onclick = openAnnouncementModal;
  }

  function openAnnouncementModal() {
    openModal("Create Founder announcement", `<div class="form-stack"><label for="announcementTitle">Title</label><input id="announcementTitle" maxlength="120" required><label for="announcementMessage">Message</label><textarea id="announcementMessage" maxlength="5000" required></textarea><label for="announcementStart">Publish start date (optional)</label><input id="announcementStart" type="datetime-local"><label for="announcementStatus">Status</label><select id="announcementStatus"><option value="published">Publish</option><option value="draft">Save draft</option></select><p class="form-message" role="status"></p><small class="muted">This stores a PlatformAnnouncement. Member delivery/read status and scheduled delivery are not available through this module.</small></div>`, "Save announcement", async node => {
      const title = node.querySelector("#announcementTitle").value.trim();
      const message = node.querySelector("#announcementMessage").value.trim();
      if (title.length < 3 || message.length < 10) throw new Error("Title must have at least 3 characters and message at least 10.");
      await api("/announcements", { method: "POST", body: { title, message, status: node.querySelector("#announcementStatus").value, startsAt: node.querySelector("#announcementStart").value || null } });
      toast("Announcement saved.");
      await renderAnnouncements();
    });
  }

  async function renderProfile() {
    const result = await api("/profile");
    state.founder = result.profile;
    updateFounderIdentity();
    const profile = result.profile;
    const image = profile.profilePictureUrl
      ? `<img class="profile-preview-image" src="${esc(profile.profilePictureUrl)}" alt="Founder profile picture">`
      : `<span class="profile-preview-fallback">${esc((profile.firstName || "F").slice(0, 1).toUpperCase())}</span>`;
    const pictureActions = profile.profilePictureUrl
      ? `<button class="button" id="removeProfilePicture" type="button">Remove picture</button>`
      : "";
    content.innerHTML = `${pageHead("My profile", "Manage your Founder profile and the picture shown in Founder HQ.")}
      ${panel("Profile picture", `<div class="founder-profile-picture-row"><div class="profile-preview">${image}</div><div class="founder-profile-picture-actions"><label class="button button-primary" for="profilePictureInput">${profile.profilePictureUrl ? "Change picture" : "Upload picture"}</label><input class="visually-hidden" id="profilePictureInput" type="file" accept="image/jpeg,image/png,image/webp"><small class="muted">JPEG, PNG, or WebP · maximum 3 MB</small>${pictureActions}</div></div><p id="profilePictureMessage" class="form-message" role="status" aria-live="polite"></p>`) }
      ${panel("Founder details", `<form id="founderProfileForm" class="form-stack profile-form">
        <label for="profileFirstName">First name</label><input id="profileFirstName" name="firstName" maxlength="60" value="${esc(profile.firstName)}" required>
        <label for="profileLastName">Last name</label><input id="profileLastName" name="lastName" maxlength="60" value="${esc(profile.lastName)}" required>
        <label for="profilePhone">Phone number</label><input id="profilePhone" name="phone" type="tel" maxlength="25" value="${esc(profile.phone)}" required>
        <div class="profile-grid"><div class="profile-item"><small>Founder username</small><strong>@${esc(profile.username)}</strong></div><div class="profile-item"><small>Email</small><strong>${esc(profile.email)}</strong></div><div class="profile-item"><small>Account status</small><strong>${esc(profile.status)}</strong></div><div class="profile-item"><small>Founder since</small><strong>${esc(date(profile.createdAt))}</strong></div></div>
        <p id="founderProfileMessage" class="form-message" role="status" aria-live="polite"></p>
        <button class="button button-primary" type="submit">Save profile</button>
      </form>`)}`;

    $("#founderProfileForm").addEventListener("submit", async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const message = $("#founderProfileMessage");
      const submit = form.querySelector("[type=submit]");
      submit.disabled = true;
      message.textContent = "Saving your profile…";
      message.classList.remove("error");
      try {
        const updated = await api("/profile", {
          method: "PATCH",
          body: {
            firstName: form.elements.firstName.value.trim(),
            lastName: form.elements.lastName.value.trim(),
            phone: form.elements.phone.value.trim()
          }
        });
        state.founder = updated.profile;
        updateFounderIdentity();
        message.textContent = "Founder profile saved.";
        toast("Profile updated.");
      } catch (error) {
        message.textContent = error.message;
        message.classList.add("error");
      } finally {
        submit.disabled = false;
      }
    });

    $("#profilePictureInput").addEventListener("change", async event => {
      const input = event.currentTarget;
      const file = input.files?.[0];
      if (!file) return;
      const message = $("#profilePictureMessage");
      message.textContent = "Authorizing your picture upload…";
      message.classList.remove("error");
      input.disabled = true;
      try {
        const signed = await api("/profile/picture/signature", {
          method: "POST",
          body: { size: file.size, type: file.type, originalName: file.name }
        });
        const formData = new FormData();
        formData.append("file", file);
        formData.append("api_key", signed.apiKey);
        formData.append("timestamp", String(signed.params.timestamp));
        formData.append("public_id", signed.params.public_id);
        formData.append("overwrite", String(signed.params.overwrite));
        formData.append("allowed_formats", signed.params.allowed_formats);
        formData.append("signature", signed.signature);
        const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(signed.cloudName)}/image/upload`, { method: "POST", body: formData });
        const uploaded = await response.json().catch(() => ({}));
        if (!response.ok || !uploaded.public_id) throw new Error(uploaded.error?.message || "The picture upload failed.");
        const completed = await api("/profile/picture/complete", { method: "POST", body: { publicId: uploaded.public_id } });
        state.founder.profilePictureUrl = completed.profilePictureUrl;
        updateFounderIdentity();
        message.textContent = "Founder profile picture updated.";
        toast("Profile picture updated.");
        await renderProfile();
      } catch (error) {
        message.textContent = error.message;
        message.classList.add("error");
      } finally {
        input.disabled = false;
        input.value = "";
      }
    });

    const removePicture = $("#removeProfilePicture");
    if (removePicture) removePicture.addEventListener("click", async () => {
      removePicture.disabled = true;
      try {
        await api("/profile/picture", { method: "DELETE" });
        state.founder.profilePictureUrl = null;
        updateFounderIdentity();
        toast("Profile picture removed.");
        await renderProfile();
      } catch (error) {
        $("#profilePictureMessage").textContent = error.message;
        $("#profilePictureMessage").classList.add("error");
        removePicture.disabled = false;
      }
    });
  }

  async function render() {
    content.innerHTML = `<div class="loading-state">Loading ${esc(labels[state.view] || "Founder HQ")}…</div>`;
    const renderers = { overview: renderOverview, deviceTransfers: renderDeviceTransfers, members: renderMembers, notifications: renderAccountNotifications, leaderboard: renderLeaderboard, minutes: renderMinutes, referrals: renderReferrals, wallets: renderWallets, jobs: renderJobs, jobAvailability: renderJobAvailability, activity: renderActivity, announcements: renderAnnouncements, profile: renderProfile };
    await (renderers[state.view] || renderOverview)();
  }

  document.querySelectorAll(".nav-item[data-view]").forEach(button => button.addEventListener("click", () => setView(button.dataset.view)));
  $("#menuToggle").addEventListener("click", () => {
    const open = $("#sidebar").classList.toggle("open");
    $("#menuToggle").setAttribute("aria-expanded", String(open));
  });
  $("#signOut").addEventListener("click", async () => {
    try { await api("/auth/logout", { method: "POST", body: {} }); }
    catch (error) { toast(error.message); return; }
    location.replace("/login.html");
  });
  content.addEventListener("click", event => {
    const button = event.target.closest("[data-page-action]");
    if (!button || button.disabled) return;
    state[`${button.dataset.pageAction}Page`] = Number(button.dataset.page);
    render().catch(showError);
  });

  (async () => {
    try {
      const session = await api("/auth/session");
      state.csrf = session.csrfToken;
      state.founder = session.founder;
      updateFounderIdentity();
      $("#founderAvatar").addEventListener("click", () => setView("profile"));
      await render();
    } catch (error) {
      if (!location.pathname.endsWith("login.html")) location.replace("/login.html");
    }
  })();
})();