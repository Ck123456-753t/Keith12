"use strict";

(() => {
  const API = String(window.PTW_API_BASE || "").replace(/\/+$/, "");
  const $ = (id) => document.getElementById(id);

  async function api(path) {
    if (!API) throw new Error("API is not configured.");

    const response = await fetch(API + path, {
      credentials: "include",
      headers: { Accept: "application/json" }
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || data.success === false) {
      throw new Error(data.message || "Request failed.");
    }

    return data;
  }

  function setValue(id, value) {
    const element = $(id);
    if (element) element.textContent = value;
  }

  function money(value) {
    const amount = Number(value);
    return Number.isFinite(amount) ? "$" + amount.toFixed(2) : "—";
  }

  function cents(value) {
    const amount = Number(value);
    return Number.isFinite(amount) ? money(amount / 100) : "—";
  }

  function setUnavailable(id) {
    setValue(id, "—");
  }

  async function loadIdentityAndMembership() {
    const [sessionResult, notesResult] = await Promise.allSettled([
      api("/auth/me"),
      api("/notes/dashboard")
    ]);

    if (sessionResult.status === "fulfilled") {
      const user = sessionResult.value.user || {};
      const firstName = String(user.firstName || "").trim();
      const username = String(user.username || "").trim();
      const displayName = firstName || username || "Member";

      setValue("memberGreeting", "Welcome, " + displayName);
      setValue(
        "profileButton",
        displayName.slice(0, 1).toUpperCase()
      );
    } else {
      setValue("memberGreeting", "Welcome");
      console.warn("Member identity unavailable:", sessionResult.reason);
    }

    if (notesResult.status === "fulfilled") {
      const dashboard = notesResult.value.dashboard || {};

      const pointsLink = document.querySelector(
        '[data-notes-membership-only]'
      );

      if (dashboard.hasNotesMembership === true) {
        if (pointsLink) pointsLink.hidden = false;

        setValue(
          "notesPointsValue",
          Number.isFinite(Number(dashboard.pointsBalance))
            ? Number(dashboard.pointsBalance).toLocaleString()
            : "—"
        );

        const pointsCard = $("notesPointsCard");
        if (pointsCard) pointsCard.hidden = false;
      } else {
        if (pointsLink) pointsLink.hidden = true;

        const pointsCard = $("notesPointsCard");
        if (pointsCard) pointsCard.hidden = true;
      }
    } else {
      const pointsLink = document.querySelector(
        '[data-notes-membership-only]'
      );
      if (pointsLink) pointsLink.hidden = true;

      const pointsCard = $("notesPointsCard");
      if (pointsCard) pointsCard.hidden = true;

      console.warn("Notes membership unavailable:", notesResult.reason);
    }
  }

  async function loadWallet() {
    try {
      const data = await api("/notes/wallet/");
      const wallet = data.wallet || {};

      setValue("totalEarningsValue", money(wallet.totalEarnings));
      setValue("availableBalanceValue", money(wallet.availableBalance));
    } catch (error) {
      setUnavailable("totalEarningsValue");
      setUnavailable("availableBalanceValue");
      console.warn("Notes wallet unavailable:", error);
    }
  }

  async function loadTaskCounts() {
    try {
      const data = await api("/notes/tasks/mine");
      const assignments = Array.isArray(data.assignments)
        ? data.assignments
        : [];

      const active = assignments.filter(
        (task) => String(task.status || "").toLowerCase() === "assigned"
      ).length;

      setValue("activeTasksValue", active.toLocaleString());
    } catch (error) {
      setUnavailable("activeTasksValue");
      console.warn("Active Notes tasks unavailable:", error);
    }

    try {
      const data = await api("/notes/tasks/submissions");
      const submissions = Array.isArray(data.submissions)
        ? data.submissions
        : [];

      setValue("submittedTasksValue", submissions.length.toLocaleString());
    } catch (error) {
      setUnavailable("submittedTasksValue");
      console.warn("Notes submissions unavailable:", error);
    }
  }

  async function initialize() {
    await Promise.allSettled([
      loadIdentityAndMembership(),
      loadWallet(),
      loadTaskCounts()
    ]);
  }

  initialize();
})();
