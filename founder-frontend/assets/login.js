"use strict";

const form = document.getElementById("loginForm");
const message = document.getElementById("loginMessage");

form.addEventListener("submit", async event => {
  event.preventDefault();
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  button.textContent = "Verifying…";
  message.textContent = "";
  message.className = "form-message";
  try {
    const response = await fetch("/api/founder/auth/login", {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: form.identifier.value, password: form.password.value })
    });
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.message || "Sign-in failed.");
    location.replace("/");
  } catch (error) {
    message.textContent = error.message || "Could not reach Founder HQ.";
    message.classList.add("error");
    button.disabled = false;
    button.textContent = "Sign in to Founder HQ";
  }
});