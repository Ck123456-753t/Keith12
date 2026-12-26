"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  EMAIL_DELIVERY_CONFIGURATION_ERROR_CODE,
  validateEmailDeliveryConfiguration,
  sendEmail,
  sendBatchEmails
} = require("../src/services/emailDeliveryService");

const ENV_KEYS = ["NODE_ENV", "RESEND_API_KEY", "EMAIL_FROM", "PUBLIC_SITE_URL"];

function restoreEnvironment(previous) {
  for (const key of ENV_KEYS) {
    if (previous[key] === undefined) delete process.env[key];
    else process.env[key] = previous[key];
  }
}

function setupEnvironment() {
  process.env.NODE_ENV = "test";
  process.env.RESEND_API_KEY = "test-resend-key";
  process.env.EMAIL_FROM = "PrimeTask Test <test@example.com>";
  process.env.PUBLIC_SITE_URL = "https://primetask.example";
}

test("email delivery configuration requires provider credentials and a valid sender", async t => {
  const previous = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]));
  t.after(() => restoreEnvironment(previous));
  setupEnvironment();

  delete process.env.RESEND_API_KEY;
  assert.throws(
    () => validateEmailDeliveryConfiguration(),
    error => error.code === EMAIL_DELIVERY_CONFIGURATION_ERROR_CODE && error.configuration === true
  );

  process.env.RESEND_API_KEY = "test-resend-key";
  process.env.EMAIL_FROM = "not-an-email";
  assert.throws(() => validateEmailDeliveryConfiguration(), /EMAIL_FROM must be a valid email address/);

  process.env.EMAIL_FROM = "PrimeTask Test <test@example.com>";
  process.env.PUBLIC_SITE_URL = "http://primetask.example";
  process.env.NODE_ENV = "production";
  assert.throws(() => validateEmailDeliveryConfiguration({ requirePublicSiteUrl: true }), /HTTPS URL in production/);
});

test("sendEmail enforces recipient validation and returns the provider message ID", async t => {
  const previous = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]));
  const previousFetch = global.fetch;
  t.after(() => {
    restoreEnvironment(previous);
    global.fetch = previousFetch;
  });
  setupEnvironment();

  let request;
  global.fetch = async (url, options) => {
    request = { url, options, payload: JSON.parse(options.body) };
    return { ok: true, status: 200, json: async () => ({ id: "email-123" }) };
  };

  const result = await sendEmail({
    to: "member@example.com",
    subject: "A PrimeTask update",
    text: "Hello member",
    idempotencyKey: "delivery-test-123"
  });

  assert.deepEqual(result, { accepted: true, messageId: "email-123", id: "email-123" });
  assert.equal(request.url, "https://api.resend.com/emails");
  assert.equal(request.options.headers.Authorization, "Bearer test-resend-key");
  assert.equal(request.options.headers["Idempotency-Key"], "delivery-test-123");
  assert.deepEqual(request.payload.to, ["member@example.com"]);
  assert.equal(request.payload.from, "PrimeTask Test <test@example.com>");

  await assert.rejects(
    sendEmail({ to: "invalid-recipient", subject: "No", text: "No" }),
    /Email recipient must be a valid email address/
  );

  global.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
  await assert.rejects(
    sendEmail({ to: "member@example.com", subject: "Incomplete", text: "No" }),
    error => error.retryable === true && /message ID/.test(error.message)
  );
});

test("sendEmail preserves provider status and retryability on rejection", async t => {
  const previous = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]));
  const previousFetch = global.fetch;
  t.after(() => {
    restoreEnvironment(previous);
    global.fetch = previousFetch;
  });
  setupEnvironment();

  global.fetch = async () => ({
    ok: false,
    status: 503,
    json: async () => ({ message: "provider temporarily unavailable" })
  });

  await assert.rejects(
    sendEmail({ to: "member@example.com", subject: "Retry me", text: "Hello" }),
    error => error.status === 503 && error.retryable === true && /provider temporarily unavailable/.test(error.message)
  );
});

test("sendBatchEmails validates each message and sends through the batch endpoint", async t => {
  const previous = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]));
  const previousFetch = global.fetch;
  t.after(() => {
    restoreEnvironment(previous);
    global.fetch = previousFetch;
  });
  setupEnvironment();

  let request;
  global.fetch = async (url, options) => {
    request = { url, options, payload: JSON.parse(options.body) };
    return { ok: true, status: 200, json: async () => ({ data: [{ id: "batch-1" }] }) };
  };

  const response = await sendBatchEmails({
    emails: [{ to: ["member@example.com"], subject: "Batch update", text: "Hello" }]
  }, "batch-test-123");

  assert.deepEqual(response, { data: [{ id: "batch-1" }] });
  assert.equal(request.url, "https://api.resend.com/emails/batch");
  assert.equal(request.options.headers["Idempotency-Key"], "batch-test-123");
  assert.equal(request.payload[0].from, "PrimeTask Test <test@example.com>");
  assert.deepEqual(request.payload[0].to, ["member@example.com"]);
});