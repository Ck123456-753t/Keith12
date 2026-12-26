"use strict";

const RESEND_EMAIL_URL = "https://api.resend.com/emails";
const RESEND_EMAIL_BATCH_URL = "https://api.resend.com/emails/batch";
const EMAIL_DELIVERY_CONFIGURATION_ERROR_CODE = "EMAIL_DELIVERY_CONFIGURATION_MISSING";
const VALID_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function configurationError(message) {
  const error = new Error(message);
  error.code = EMAIL_DELIVERY_CONFIGURATION_ERROR_CODE;
  error.configuration = true;
  error.retryable = true;
  return error;
}

function providerError(message, status) {
  const error = new Error(message);
  error.status = status;
  error.retryable = status === 429 || status >= 500;
  return error;
}

function senderAddress(value) {
  const sender = String(value || "").trim();
  const displayNameMatch = sender.match(/^.+<([^<>\s]+@[^<>\s]+)>$/);
  return displayNameMatch ? displayNameMatch[1] : sender;
}

function validateEmailAddress(value, fieldName) {
  const email = String(value || "").trim();
  if (!email || email.length > 254 || !VALID_EMAIL.test(email)) {
    throw new Error(`${fieldName} must be a valid email address.`);
  }
  return email;
}

function validateSender(value) {
  const sender = String(value || "").trim();
  if (!sender || /[\r\n]/.test(sender)) {
    throw configurationError("EMAIL_FROM must be configured without header line breaks.");
  }
  validateEmailAddress(senderAddress(sender), "EMAIL_FROM");
  return sender;
}

function validateEmailDeliveryConfiguration({ requirePublicSiteUrl = false } = {}) {
  const apiKey = String(process.env.RESEND_API_KEY || "").trim();
  if (!apiKey) throw configurationError("RESEND_API_KEY must be configured for email delivery.");

  const from = validateSender(process.env.EMAIL_FROM);
  let publicSiteUrl = null;
  if (requirePublicSiteUrl || process.env.PUBLIC_SITE_URL) {
    const configuredUrl = String(process.env.PUBLIC_SITE_URL || "").trim();
    if (!configuredUrl) throw configurationError("PUBLIC_SITE_URL must be configured for email links.");
    let parsed;
    try {
      parsed = new URL(configuredUrl);
    } catch {
      throw configurationError("PUBLIC_SITE_URL must be a valid URL.");
    }
    if (!["http:", "https:"].includes(parsed.protocol) ||
      (process.env.NODE_ENV === "production" && parsed.protocol !== "https:")) {
      throw configurationError("PUBLIC_SITE_URL must be a valid HTTPS URL in production.");
    }
    publicSiteUrl = parsed;
  }

  return { apiKey, from, publicSiteUrl };
}

async function readProviderPayload(response) {
  if (typeof response.json === "function") {
    const payload = await response.json().catch(() => null);
    if (payload !== null) return payload;
  }
  if (typeof response.text === "function") return await response.text().catch(() => "");
  return null;
}

function providerMessage(payload, fallback) {
  if (payload && typeof payload === "object") {
    if (typeof payload.message === "string" && payload.message) return payload.message;
    if (typeof payload.error === "string" && payload.error) return payload.error;
    if (payload.error && typeof payload.error.message === "string" && payload.error.message) return payload.error.message;
  }
  if (typeof payload === "string" && payload) return payload.slice(0, 500);
  return fallback;
}

async function requestResend(url, body, { idempotencyKey } = {}) {
  const { apiKey } = validateEmailDeliveryConfiguration();
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {})
      },
      body: JSON.stringify(body)
    });
  } catch (error) {
    const deliveryError = new Error(`Resend request failed: ${error.message || error}`);
    deliveryError.retryable = true;
    deliveryError.cause = error;
    throw deliveryError;
  }

  const payload = await readProviderPayload(response);
  if (!response.ok) {
    throw providerError(
      `Resend rejected the email request (HTTP ${response.status}): ${providerMessage(payload, "No provider details were returned.").slice(0, 500)}`,
      response.status
    );
  }
  return payload || {};
}

function normalizedResult(payload) {
  const messageId = payload?.id || payload?.data?.id || null;
  if (!messageId) {
    const error = new Error("Resend returned an incomplete acceptance response without a message ID.");
    error.retryable = true;
    throw error;
  }
  return { accepted: true, messageId, id: messageId };
}

async function sendEmail({ to, subject, text, html, headers, idempotencyKey, from } = {}) {
  const configuration = validateEmailDeliveryConfiguration();
  const recipient = validateEmailAddress(to, "Email recipient");
  if (typeof subject !== "string" || !subject.trim() || /[\r\n]/.test(subject)) throw new Error("Email subject is required and must not contain line breaks.");
  if (typeof text !== "string" && typeof html !== "string") throw new Error("Email text or HTML content is required.");
  const sender = from ? validateSender(from) : configuration.from;

  const payload = await requestResend(RESEND_EMAIL_URL, {
    from: sender,
    to: [recipient],
    subject,
    ...(typeof text === "string" ? { text } : {}),
    ...(typeof html === "string" ? { html } : {}),
    ...(headers ? { headers } : {})
  }, { idempotencyKey });
  return normalizedResult(payload);
}

async function sendBatchEmails({ emails } = {}, idempotencyKey) {
  const configuration = validateEmailDeliveryConfiguration();
  if (!Array.isArray(emails) || emails.length === 0) throw new Error("At least one email is required for batch delivery.");
  const messages = emails.map((email, index) => {
    if (!email || typeof email !== "object") throw new Error(`Email ${index + 1} is invalid.`);
    const recipients = Array.isArray(email.to) ? email.to : [email.to];
    if (recipients.length !== 1) throw new Error(`Email ${index + 1} must have exactly one recipient.`);
    const recipient = validateEmailAddress(recipients[0], `Email ${index + 1} recipient`);
    if (typeof email.subject !== "string" || !email.subject.trim() || /[\r\n]/.test(email.subject)) throw new Error(`Email ${index + 1} subject is required and must not contain line breaks.`);
    if (typeof email.text !== "string" && typeof email.html !== "string") throw new Error(`Email ${index + 1} content is required.`);
    return {
      ...email,
      from: email.from ? validateSender(email.from) : configuration.from,
      to: [recipient]
    };
  });
  return requestResend(RESEND_EMAIL_BATCH_URL, messages, { idempotencyKey });
}

module.exports = {
  RESEND_EMAIL_URL,
  RESEND_EMAIL_BATCH_URL,
  EMAIL_DELIVERY_CONFIGURATION_ERROR_CODE,
  validateEmailDeliveryConfiguration,
  sendEmail,
  sendBatchEmails
};