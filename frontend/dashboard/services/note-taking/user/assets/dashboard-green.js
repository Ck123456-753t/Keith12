"use strict";

(() => {
  const $ = id => document.getElementById(id);
  const API_PATHS = ["/assets/js/config.js", "/frontend/assets/js/config.js"];

  const money = value => {
    const amount = Number(value);
    return Number.isFinite(amount)
      ? "$" + amount.toLocaleString("en-US", {minimumFractionDigits:2, maximumFractionDigits:2})
      : "—";
  };

  async function loadConfig(index = 0) {
    if (window.PTW_API_BASE) return;

    if (index >= API_PATHS.length) {
      throw new Error("PrimeTask API configuration could not be loaded.");
    }

    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = API_PATHS[index];
      script.onload = () => window.PTW_API_BASE ? resolve() : reject(new Error("Configuration missing"));
      script.onerror = () => reject(new Error("Configuration unavailable"));
      document.head.appendChild(script);
    }).catch(() => loadConfig(index + 1));
  }

  async function api(path, options = {}) {
    const response = await fetch(
      String(window.PTW_API_BASE).replace(/\/+$/, "") + path,
      {
        credentials: "include",
        ...options,
        headers: {
          Accept: "application/json",
          ...(options.body ? {"Content-Type":"application/json"} : {}),
          ...(options.headers || {})
        }
      }
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok || data.success === false) {
      const detail =
        data.message ||
        data.error ||
        data.code ||
        "No error message returned by the server.";

      throw new Error(
        "HTTP " + response.status + " on " + path + ": " + detail
      );
    }

    return data;
  }

  function set(id, value) {
    const element = $(id);
    if (element) element.textContent = value;
  }

  function showError(id, error) {
    set(id, error.message || "Unable to load this information.");
    console.error("PrimeTask dashboard:", error);
  }

  function greeting() {
    const hour = new Date().getHours();
    const period = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
    set("greetingTime", period.toUpperCase());
    set("todayDate", new Date().toLocaleDateString(undefined, {
      weekday:"long", day:"numeric", month:"long", year:"numeric"
    }));
  }

  async function loadIdentity() {
    const data = await api("/auth/me");
    const user = data.user || {};
    const name = [user.firstName, user.lastName].filter(Boolean).join(" ").trim()
      || user.username
      || user.name
      || "Member";

    set("memberGreeting", "Welcome back, " + name);
    set("profileButton", name.charAt(0).toUpperCase());
  }

  async function loadWallet() {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    try {
      const data = await api("/notes/wallet/", {
        signal: controller.signal,
        cache: "no-store"
      });

      const wallet = data.wallet || {};

      set("availableBalanceValue", money(wallet.availableBalance));
      set("totalEarningsValue", money(wallet.totalEarnings));
      set("balanceCaption", "Your current available Notes earnings balance.");
    } catch (error) {
      if (error.name === "AbortError") {
        throw new Error("Wallet request timed out after 15 seconds. Check the API connection.");
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  async function loadTasks() {
    const [mine, available] = await Promise.allSettled([
      api("/notes/tasks/mine"),
      api("/notes/tasks/available")
    ]);

    if (mine.status === "fulfilled") {
      const tasks = Array.isArray(mine.value.assignments) ? mine.value.assignments : [];
      const active = tasks.filter(task =>
        String(task.status || "").toLowerCase() === "assigned"
      ).length;
      set("activeTasksValue", active.toLocaleString());
    } else {
      showError("activeTasksValue", mine.reason);
    }

    if (available.status === "rejected") {
      console.warn("Available task count unavailable:", available.reason);
    }
  }

  async function loadSubmissions() {
    const data = await api("/notes/tasks/submissions");
    const submissions = Array.isArray(data.submissions) ? data.submissions : [];

    const counts = {
      submitted: submissions.filter(item => item.status === "submitted").length,
      approved: submissions.filter(item => item.status === "approved").length,
      rejected: submissions.filter(item => item.status === "rejected").length
    };

    set("submittedCount", counts.submitted.toLocaleString());
    set("approvedCount", counts.approved.toLocaleString());
    set("rejectedCount", counts.rejected.toLocaleString());
    set("submittedTasksValue", submissions.length.toLocaleString());
  }

  function withdrawalMessage(message, error = false) {
    const element = $("withdrawalMessage");
    if (!element) return;
    element.textContent = message;
    element.classList.toggle("error", error);
  }

  function setupWithdrawals() {
    const form = $("withdrawalForm");
    const amount = $("withdrawalAmount");
    const phone = $("withdrawalPhone");
    const quote = $("withdrawalQuote");
    const submit = $("submitWithdrawalBtn");
    let quoteTimer;

    $("openWithdrawalBtn")?.addEventListener("click", () => {
      form.classList.add("open");
      amount.focus();
    });

    $("closeWithdrawalBtn")?.addEventListener("click", () => {
      form.classList.remove("open");
      withdrawalMessage("");
    });

    amount?.addEventListener("input", () => {
      clearTimeout(quoteTimer);
      quoteTimer = setTimeout(async () => {
        if (!amount.value.trim()) {
          quote.textContent = "Enter an amount to calculate the estimated M-Pesa payout.";
          return;
        }

        quote.textContent = "Calculating estimate…";

        try {
          const data = await api(
            "/notes/withdrawals/quote?amount=" + encodeURIComponent(amount.value.trim())
          );

          if (data.payoutAmountKes === null) {
            quote.textContent = `Allowed amount: ${money(data.minimumAmount)} to ${money(data.maximumAmount)}.`;
            return;
          }

          quote.textContent =
            `Estimated payout: KES ${Number(data.payoutAmountKes).toLocaleString()} · ` +
            `Rate: 1 USD = KES ${Number(data.exchangeRateKesPerUsd).toFixed(2)}`;
        } catch (error) {
          quote.textContent = error.message;
        }
      }, 350);
    });

    submit?.addEventListener("click", async () => {
      const withdrawalAmount = amount.value.trim();
      const phoneNumber = phone.value.trim();

      if (!withdrawalAmount || !phoneNumber) {
        withdrawalMessage("Enter both the withdrawal amount and M-Pesa phone number.", true);
        return;
      }

      submit.disabled = true;
      submit.textContent = "Submitting…";
      withdrawalMessage("");

      try {
        const data = await api("/notes/withdrawals/", {
          method: "POST",
          body: JSON.stringify({amount:withdrawalAmount, phoneNumber})
        });

        withdrawalMessage(
          "Withdrawal request submitted. Reference: " +
          (data.withdrawal?.requestId || "Submitted")
        );

        amount.value = "";
        phone.value = "";
        quote.textContent = "Enter an amount to calculate the estimated M-Pesa payout.";

        await loadWallet();
      } catch (error) {
        withdrawalMessage(error.message, true);
      } finally {
        submit.disabled = false;
        submit.textContent = "Submit withdrawal";
      }
    });
  }

  async function initialize() {
    greeting();
    setupWithdrawals();

    try {
      await loadConfig();
    } catch (error) {
      showError("balanceCaption", error);
      return;
    }

    const results = await Promise.allSettled([
      loadIdentity(),
      loadWallet(),
      loadTasks(),
      loadSubmissions()
    ]);

    results.forEach((result, index) => {
      if (result.status === "rejected") {
        const fields = [
          "memberGreeting",
          "availableBalanceValue",
          "activeTasksValue",
          "submittedTasksValue"
        ];

        console.error("Dashboard section failed:", fields[index], result.reason);

        if (index === 1) {
          set("availableBalanceValue", "Unavailable");
          set("totalEarningsValue", "Unavailable");

          const walletError =
            result.reason?.message ||
            result.reason?.name ||
            String(result.reason || "Unknown wallet error");

          const caption = $("balanceCaption");

          if (caption) {
            caption.textContent = "WALLET ERROR: " + walletError;
            caption.style.cssText =
              "display:block!important;color:#b42318!important;" +
              "font-size:13px!important;font-weight:700!important;" +
              "line-height:1.5!important;margin-top:10px!important;" +
              "overflow-wrap:anywhere!important;";
          }
        }
      }
    });
  }

  initialize();
})();
