"use strict";

(() => {
  if (document.body.dataset.adminPage !== "memberships") return;

  const API_BASE = String(
    window.PTW_API_BASE ||
    document.body.dataset.apiBase ||
    "http://127.0.0.1:5001/api"
  ).replace(/\/+$/, "");
  const status = document.querySelector("#na-status");
  const content = document.querySelector("#membership-page-content");

  const serviceLabels = {
    transcription: "Transcription",
    "note-taking": "Note-taking",
    "data-entry": "Data entry",
    "academic-writing": "Academic writing"
  };

  const state = {
    plans: [],
    settings: null,
    queues: { reconciliation: [], fulfilment: [] },
    editingPlan: null
  };

  function setStatus(text, kind = "info") {
    status.textContent = text;
    status.dataset.kind = kind;
  }

  function make(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = String(text);
    if (className) node.className = className;
    return node;
  }

  function appendText(parent, tag, text, className) {
    const node = make(tag, text, className);
    parent.appendChild(node);
    return node;
  }

  async function request(path, options = {}) {
    const response = await fetch(API_BASE + path, {
      method: options.method || "GET",
      credentials: "include",
      headers: {
        Accept: "application/json",
        ...(options.body !== undefined ? { "Content-Type": "application/json" } : {})
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {})
    });
    const payload = await response.json().catch(() => ({}));

    if (!response.ok || payload.success === false) {
      if (response.status === 401) {
        throw new Error("Your administrator session is missing or expired. Sign in again.");
      }
      if (response.status === 403) {
        throw new Error("Founder or administrator access is required for this page.");
      }
      throw new Error(payload.message || `Request failed (${response.status}).`);
    }

    return payload;
  }

  function usd(value) {
    const amount = Number(value);
    return Number.isFinite(amount)
      ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount)
      : "USD unavailable";
  }

  function kes(value) {
    const amount = Number(value);
    return Number.isFinite(amount)
      ? "KSh " + amount.toLocaleString("en-KE")
      : "Not configured";
  }

  function sortedPlans() {
    return state.plans.slice().sort((a, b) => {
      const difference = Number(a.price || 0) - Number(b.price || 0);
      return difference || String(a.name || a.key).localeCompare(String(b.name || b.key));
    });
  }

  function inputField(labelText, name, type, value, options = {}) {
    const label = make("label", undefined, "membership-admin-field");
    appendText(label, "span", labelText);
    const input = make(type === "textarea" ? "textarea" : type === "select" ? "select" : "input");
    input.name = name;
    if (type !== "textarea" && type !== "select") input.type = type;
    if (value !== undefined && value !== null) input.value = value;
    Object.entries(options).forEach(([key, optionValue]) => {
      if (key !== "help") input[key] = optionValue;
    });
    if (options.help) appendText(label, "small", options.help);
    label.appendChild(input);
    return { label, input };
  }

  function toggleField(text, checked, name, help) {
    const label = make("label", undefined, "membership-admin-toggle");
    const input = make("input");
    input.type = "checkbox";
    input.name = name;
    input.checked = Boolean(checked);
    const copy = make("span");
    appendText(copy, "strong", text);
    if (help) appendText(copy, "span", help, "membership-admin-muted");
    label.append(input, copy);
    return { label, input };
  }

  function renderRouteBuilder(container, rules) {
    container.replaceChildren();
    const ruleMap = new Map((Array.isArray(rules) ? rules : []).map(rule => [
      String(rule.fromPlanKey || "").toLowerCase(),
      rule
    ]));

    sortedPlans().forEach(source => {
      const row = make("div", undefined, "membership-route-row");
      row.dataset.source = source.key;

      const sourceCopy = make("div", undefined, "membership-route-source");
      appendText(sourceCopy, "span", source.name || source.key);
      appendText(sourceCopy, "small", `${source.key} · ${usd(source.price)}`);

      const destinations = make("div", undefined, "membership-route-destinations");
      const higherPlans = sortedPlans().filter(plan =>
        plan.key !== source.key && Number(plan.price) > Number(source.price)
      );
      const rule = ruleMap.get(String(source.key).toLowerCase());
      const selected = new Set(Array.isArray(rule?.toPlanKeys) ? rule.toPlanKeys : []);

      if (!higherPlans.length) {
        appendText(destinations, "span", "No higher-priced destination plans are available.", "membership-admin-muted");
      } else {
        higherPlans.forEach(destination => {
          const label = make("label");
          const input = make("input");
          input.type = "checkbox";
          input.value = destination.key;
          input.checked = selected.has(destination.key);
          label.append(input, document.createTextNode(`${destination.name || destination.key} (${usd(destination.price)})`));
          destinations.appendChild(label);
        });
      }

      const enabled = make("label", undefined, "membership-route-enabled");
      const enabledInput = make("input");
      enabledInput.type = "checkbox";
      enabledInput.checked = rule ? rule.enabled !== false : true;
      enabled.append(enabledInput, document.createTextNode("Enabled"));
      row.append(sourceCopy, destinations, enabled);
      container.appendChild(row);
    });
  }

  function collectUpgradeRules(container) {
    const rules = [];
    container.querySelectorAll(".membership-route-row").forEach(row => {
      const toPlanKeys = Array.from(row.querySelectorAll(".membership-route-destinations input:checked"))
        .map(input => input.value);
      if (!toPlanKeys.length) return;
      rules.push({
        fromPlanKey: row.dataset.source,
        toPlanKeys,
        enabled: row.querySelector(".membership-route-enabled input").checked
      });
    });
    return rules;
  }

  function renderUpgradeSettings() {
    const card = make("section", undefined, "membership-admin-card");
    appendText(card, "h2", "Upgrade policy");
    appendText(card, "p", "The backend calculates destination price minus current price and revalidates the source membership before payment.", "membership-admin-help");

    const form = make("form");
    const settings = state.settings || {};
    const enabled = toggleField(
      "Allow membership upgrades",
      settings.membershipUpgradesEnabled !== false,
      "membershipUpgradesEnabled",
      "Disable this to reject new upgrade quotes and payment initiation."
    );
    form.appendChild(enabled.label);

    const pricing = inputField("Upgrade pricing rule", "membershipUpgradePricingRule", "select", undefined, {
      help: "The supported rule is destination price minus current price."
    });
    const pricingOption = make("option", "Destination price minus current price");
    pricingOption.value = "price_difference";
    pricing.input.appendChild(pricingOption);
    pricing.input.value = settings.membershipUpgradePricingRule || "price_difference";
    form.appendChild(pricing.label);

    const rate = inputField("Shared KES per USD rate", "exchangeRateKesPerUsd", "number", settings.exchangeRateKesPerUsd ?? "", {
      min: "1",
      max: "1000",
      step: "0.0001",
      inputMode: "decimal",
      required: true,
      help: "Used for upgrade M-Pesa amounts when plan-specific differences are unavailable. It also applies to new withdrawal requests."
    });
    form.appendChild(rate.label);

    const restricted = toggleField(
      "Restrict upgrade routes",
      Array.isArray(settings.membershipUpgradeRules) && settings.membershipUpgradeRules.length > 0,
      "restrictUpgradeRoutes",
      "When disabled, every higher-priced destination is allowed."
    );
    form.appendChild(restricted.label);

    const routeBuilder = make("div", undefined, "membership-route-builder");
    renderRouteBuilder(routeBuilder, settings.membershipUpgradeRules);
    routeBuilder.hidden = !restricted.input.checked;
    form.appendChild(routeBuilder);
    restricted.input.addEventListener("change", () => {
      routeBuilder.hidden = !restricted.input.checked;
    });

    const notice = appendText(form, "p", "", "membership-form-notice");
    const actions = make("div", undefined, "membership-admin-actions");
    const save = make("button", "Save upgrade settings", "membership-admin-button primary");
    save.type = "submit";
    const reload = make("button", "Reload saved values", "membership-admin-button");
    reload.type = "button";
    reload.addEventListener("click", () => load());
    actions.append(save, reload);
    form.appendChild(actions);

    form.addEventListener("submit", async event => {
      event.preventDefault();
      notice.className = "membership-form-notice";
      notice.textContent = "";
      save.disabled = true;
      reload.disabled = true;

      try {
        const rateValue = Number(rate.input.value);
        if (!Number.isFinite(rateValue) || rateValue < 1 || rateValue > 1000 ||
            Math.round(rateValue * 10000) !== rateValue * 10000) {
          throw new Error("Enter a KES/USD rate from 1 to 1000 with up to four decimal places.");
        }

        const rules = restricted.input.checked ? collectUpgradeRules(routeBuilder) : [];
        if (restricted.input.checked && !rules.length) {
          throw new Error("Select at least one allowed upgrade route or turn off route restrictions.");
        }

        const result = await request("/admin/settings", {
          method: "PUT",
          body: {
            membershipUpgradesEnabled: enabled.input.checked,
            membershipUpgradePricingRule: pricing.input.value,
            membershipUpgradeRules: rules,
            exchangeRateKesPerUsd: rateValue
          }
        });
        state.settings = result.data;
        render();
        setStatus(result.message || "Upgrade settings saved.", "ok");
      } catch (error) {
        notice.className = "membership-form-notice error";
        notice.textContent = error.message || "Could not save upgrade settings.";
        setStatus(notice.textContent, "error");
      } finally {
        save.disabled = false;
        reload.disabled = false;
      }
    });

    card.appendChild(form);
    return card;
  }

  function renderPlanEditor() {
    const card = make("section", undefined, "membership-admin-card");
    appendText(card, "h2", state.editingPlan ? "Edit membership plan" : "Create membership plan");
    appendText(card, "p", "Plan prices and M-Pesa amounts are saved as immutable purchase snapshots when a member pays.", "membership-admin-help");

    const form = make("form");
    const plan = state.editingPlan || {};
    const field = (labelText, name, type, value, options = {}) => {
      const item = inputField(labelText, name, type, value, options);
      form.appendChild(item.label);
      return item.input;
    };

    field("Plan key", "key", "text", plan.key || "", {
      required: true, maxLength: 60, pattern: "[A-Za-z0-9_-]+", placeholder: "starter-plan"
    });
    field("Display name", "name", "text", plan.name || "", {
      required: true, maxLength: 100, placeholder: "Starter membership"
    });
    field("Price (USD)", "price", "number", plan.price ?? "", {
      required: true, min: "0.01", step: "0.01", placeholder: "15.00"
    });
    field("M-Pesa checkout amount (KSh)", "mpesaAmountKes", "number", plan.mpesaAmountKes ?? "", {
      min: "1", step: "1", placeholder: "1500",
      help: "Required before activating a plan. This is an explicit checkout amount, not an automatic USD conversion."
    });
    field("Duration (days)", "durationDays", "number", plan.durationDays || 30, {
      required: true, min: "1", max: "3660", step: "1"
    });
    field("Description", "description", "textarea", plan.description || "", {
      maxLength: 1000, rows: 3, placeholder: "Describe what members receive."
    });

    const servicesField = make("fieldset", undefined, "membership-admin-field-full");
    servicesField.appendChild(make("legend", "Included services"));
    const serviceGrid = make("div", undefined, "membership-route-destinations");
    Object.entries(serviceLabels).forEach(([value, labelText]) => {
      const label = make("label");
      const input = make("input");
      input.type = "checkbox";
      input.name = "services";
      input.value = value;
      input.checked = Array.isArray(plan.services) && plan.services.includes(value);
      label.append(input, document.createTextNode(labelText));
      serviceGrid.appendChild(label);
    });
    servicesField.appendChild(serviceGrid);
    form.appendChild(servicesField);

    const commissionsField = make("fieldset", undefined, "membership-admin-field-full");
    commissionsField.appendChild(make("legend", "Referral commissions (USD)"));
    appendText(commissionsField, "p", "Four fixed amounts, one per referral level. Enabled totals cannot exceed the plan price.", "membership-admin-muted");
    const commissionGrid = make("div", undefined, "membership-admin-field-grid");
    const commissions = Array.isArray(plan.commissionAmounts) ? plan.commissionAmounts : [0, 0, 0, 0];
    for (let index = 0; index < 4; index += 1) {
      const item = inputField(`Level ${index + 1} ($)`, `commission${index + 1}`, "number", Number(commissions[index] || 0).toFixed(2), {
        min: "0", step: "0.01"
      });
      commissionGrid.appendChild(item.label);
    }
    commissionsField.appendChild(commissionGrid);
    const commissionToggle = toggleField("Enable referral commissions", plan.commissionEnabled, "commissionEnabled");
    commissionsField.appendChild(commissionToggle.label);
    form.appendChild(commissionsField);

    const activeToggle = toggleField("Make this plan active", plan.active, "active", "An active plan must have a positive M-Pesa checkout amount.");
    form.appendChild(activeToggle.label);

    const notice = appendText(form, "p", "", "membership-form-notice");
    const actions = make("div", undefined, "membership-admin-actions");
    const save = make("button", state.editingPlan ? "Save plan changes" : "Create membership plan", "membership-admin-button primary");
    save.type = "submit";
    const clear = make("button", state.editingPlan ? "Cancel edit" : "Clear form", "membership-admin-button");
    clear.type = "button";
    clear.addEventListener("click", () => {
      state.editingPlan = null;
      render();
    });
    actions.append(save, clear);
    form.appendChild(actions);

    form.addEventListener("submit", async event => {
      event.preventDefault();
      save.disabled = true;
      clear.disabled = true;
      notice.className = "membership-form-notice";
      notice.textContent = "";

      try {
        const formData = new FormData(form);
        const price = Number(formData.get("price"));
        const mpesaRaw = String(formData.get("mpesaAmountKes") || "").trim();
        const mpesaAmountKes = mpesaRaw === "" ? null : Number(mpesaRaw);
        const durationDays = Number(formData.get("durationDays"));
        const commissionAmounts = [1, 2, 3, 4].map(level => Number(formData.get(`commission${level}`)));

        if (!Number.isFinite(price) || price <= 0 || Math.round(price * 100) !== price * 100) {
          throw new Error("Price must be a positive USD amount with no more than two decimal places.");
        }
        if (mpesaAmountKes !== null && (!Number.isSafeInteger(mpesaAmountKes) || mpesaAmountKes < 1)) {
          throw new Error("M-Pesa checkout amount must be a positive whole number of KSh.");
        }
        if (!Number.isSafeInteger(durationDays) || durationDays < 1 || durationDays > 3660) {
          throw new Error("Duration must be a whole number from 1 to 3660 days.");
        }
        if (commissionAmounts.some(amount => !Number.isFinite(amount) || amount < 0 || Math.round(amount * 100) !== amount * 100)) {
          throw new Error("Commission amounts must be non-negative USD values with no more than two decimal places.");
        }
        if (commissionToggle.input.checked && commissionAmounts.reduce((sum, amount) => sum + amount, 0) > price) {
          throw new Error("Enabled commissions cannot total more than the plan price.");
        }

        const payload = {
          key: String(formData.get("key") || "").trim(),
          name: String(formData.get("name") || "").trim(),
          description: String(formData.get("description") || "").trim(),
          price,
          mpesaAmountKes,
          durationDays,
          services: Array.from(form.querySelectorAll('input[name="services"]:checked')).map(input => input.value),
          commissionAmounts,
          commissionEnabled: commissionToggle.input.checked,
          active: activeToggle.input.checked
        };
        const id = state.editingPlan?.id;
        const result = await request(id ? `/admin/membership-plans/${encodeURIComponent(id)}` : "/admin/membership-plans", {
          method: id ? "PATCH" : "POST",
          body: payload
        });
        state.editingPlan = null;
        await load();
        setStatus(result.message || "Membership plan saved.", "ok");
      } catch (error) {
        notice.className = "membership-form-notice error";
        notice.textContent = error.message || "Could not save membership plan.";
        setStatus(notice.textContent, "error");
      } finally {
        save.disabled = false;
        clear.disabled = false;
      }
    });

    card.appendChild(form);
    return card;
  }

  function renderPlanList() {
    const card = make("section", undefined, "membership-admin-card");
    const toolbar = make("div", undefined, "membership-admin-toolbar");
    const heading = make("div");
    appendText(heading, "h2", "Membership plans");
    appendText(heading, "p", "Create, edit and activate the plans shown to members.", "membership-admin-help");
    const newButton = make("button", "+ New plan", "membership-admin-button primary");
    newButton.type = "button";
    newButton.addEventListener("click", () => {
      state.editingPlan = null;
      render();
    });
    toolbar.append(heading, newButton);
    card.appendChild(toolbar);

    const list = make("div", undefined, "membership-plan-list");
    if (!state.plans.length) appendText(list, "p", "No membership plans have been configured.", "membership-admin-muted");

    sortedPlans().forEach(plan => {
      const item = make("article", undefined, "membership-plan-card");
      const head = make("div", undefined, "membership-plan-card-head");
      const title = make("div");
      appendText(title, "h3", plan.name || plan.key);
      appendText(title, "div", plan.key, "membership-plan-key");
      const stateTag = make("span", plan.active ? "ACTIVE" : "INACTIVE", `membership-plan-status${plan.active ? "" : " inactive"}`);
      head.append(title, stateTag);
      item.appendChild(head);
      appendText(item, "div", usd(plan.price), "membership-plan-price");
      appendText(item, "div", `${plan.durationDays} days · ${kes(plan.mpesaAmountKes)} checkout`, "membership-plan-meta");
      if (plan.description) appendText(item, "p", plan.description, "membership-admin-help");

      const tags = make("div", undefined, "membership-plan-tags");
      (Array.isArray(plan.services) ? plan.services : []).forEach(service => {
        appendText(tags, "span", serviceLabels[service] || service, "membership-plan-tag");
      });
      if (!plan.services?.length) appendText(tags, "span", "No services", "membership-plan-tag");
      item.appendChild(tags);

      const actions = make("div", undefined, "membership-plan-actions");
      const edit = make("button", "Edit plan", "membership-admin-button");
      edit.type = "button";
      edit.addEventListener("click", () => {
        state.editingPlan = plan;
        render();
      });
      const toggle = make("button", plan.active ? "Deactivate" : "Activate", `membership-admin-button${plan.active ? " danger" : ""}`);
      toggle.type = "button";
      toggle.addEventListener("click", async () => {
        toggle.disabled = true;
        try {
          const result = await request(`/admin/membership-plans/${encodeURIComponent(plan.id)}/status`, {
            method: "PATCH",
            body: { active: !plan.active }
          });
          await load();
          setStatus(result.message || "Plan status updated.", "ok");
        } catch (error) {
          setStatus(error.message || "Could not update plan status.", "error");
          toggle.disabled = false;
        }
      });
      actions.append(edit, toggle);
      item.appendChild(actions);
      list.appendChild(item);
    });

    card.appendChild(list);
    return card;
  }

  function renderQueues() {
    const card = make("section", undefined, "membership-admin-card");
    appendText(card, "h2", "Payment queues");
    appendText(card, "p", "Read-only counts from the protected membership payment APIs. Use reconciliation tools before taking manual action.", "membership-admin-help");
    const grid = make("div", undefined, "membership-queue-grid");
    [
      ["Payments awaiting reconciliation", state.queues.reconciliation.length],
      ["Verified purchases awaiting fulfilment", state.queues.fulfilment.length]
    ].forEach(([label, count]) => {
      const queue = make("article", undefined, "membership-queue-card");
      appendText(queue, "h3", label);
      appendText(queue, "span", count, "membership-queue-count");
      grid.appendChild(queue);
    });
    card.appendChild(grid);
    return card;
  }

  function render() {
    content.replaceChildren();
    const grid = make("div", undefined, "membership-admin-grid");
    const left = make("div");
    left.append(renderPlanEditor(), renderPlanList());
    const right = make("div");
    right.append(renderUpgradeSettings(), renderQueues());
    grid.append(left, right);
    content.appendChild(grid);
  }

  async function load() {
    setStatus("Loading plans, upgrade policy and payment queues…");
    try {
      const [plans, settings, reconciliation, fulfilment] = await Promise.all([
        request("/admin/membership-plans"),
        request("/admin/settings"),
        request("/admin/membership-reconciliation?limit=100"),
        request("/admin/membership-fulfilment?limit=100")
      ]);
      state.plans = Array.isArray(plans.plans) ? plans.plans : [];
      state.settings = settings.data || {};
      state.queues.reconciliation = Array.isArray(reconciliation.data) ? reconciliation.data : [];
      state.queues.fulfilment = Array.isArray(fulfilment.purchases) ? fulfilment.purchases : [];
      render();
      setStatus("Membership configuration loaded from the backend.", "ok");
    } catch (error) {
      content.replaceChildren();
      setStatus(error.message || "Could not load membership configuration.", "error");
    }
  }

  load();
})();