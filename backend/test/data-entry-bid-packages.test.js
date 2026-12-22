"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const workerPage = path.resolve(
  __dirname,
  "../../frontend/dashboard/services/data-entry/worker/buy-bids.html"
);
const backendRoot = path.resolve(__dirname, "../src");

function loadPage({ apiBase = "/api", response } = {}) {
  const html = fs.readFileSync(workerPage, "utf8");
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, "Worker buy-bids page should have an inline loader");

  const elements = {
    packageGrid: { innerHTML: "" },
    userAvatar: { textContent: "PT" }
  };
  const calls = [];
  const sandbox = {
    window: { PTW_API_BASE: apiBase },
    document: { getElementById: id => elements[id] || null },
    fetch: async (url, options) => {
      calls.push({ url, options });
      return response || {
        ok: true,
        status: 200,
        json: async () => ({ success: true, packages: [] })
      };
    },
    Intl,
    Number,
    String,
    console: { error() {} }
  };

  vm.runInNewContext(script, sandbox, { filename: workerPage });
  return { calls, elements };
}

async function settle() {
  await new Promise(resolve => setImmediate(resolve));
}

test("worker loads active Data Entry bid packages using the authenticated API", async () => {
  const { calls, elements } = loadPage({
    response: {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        packages: [
          { id: "pkg-1", name: "Starter <offers>", bids: 25, priceKes: 350 },
          { id: "pkg-2", name: "Growth", bids: 200, priceKes: 1800 }
        ]
      })
    }
  });

  await settle();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/data-entry/bid-purchases/packages");
  assert.equal(calls[0].options.cache, "no-store");
  assert.equal(calls[0].options.credentials, "include");
  assert.match(elements.packageGrid.innerHTML, /Starter &lt;offers&gt;/);
  assert.match(elements.packageGrid.innerHTML, /25/);
  assert.match(elements.packageGrid.innerHTML, /200/);
  assert.match(elements.packageGrid.innerHTML, /Ksh/);
});

test("worker clearly reports when there are no active bid packages", async () => {
  const { elements } = loadPage();
  await settle();
  assert.match(elements.packageGrid.innerHTML, /no active bid packages/i);
});

test("worker shows API authorization errors instead of a permanent loading placeholder", async () => {
  const { elements } = loadPage({
    response: {
      ok: false,
      status: 403,
      json: async () => ({ message: "Data Entry access is required." })
    }
  });

  await settle();
  assert.match(elements.packageGrid.innerHTML, /Data Entry access is required/);
  assert.doesNotMatch(elements.packageGrid.innerHTML, /Loading available bid packages/);
});

test("worker package endpoint is mounted and reads active packages from MongoDB", () => {
  const server = fs.readFileSync(path.join(backendRoot, "server.js"), "utf8");
  const route = fs.readFileSync(
    path.join(backendRoot, "routes/dataEntryBidPurchases.js"),
    "utf8"
  );
  const model = fs.readFileSync(
    path.join(backendRoot, "models/DataEntryBidPackage.js"),
    "utf8"
  );

  assert.match(server, /app\.use\("\/api\/data-entry\/bid-purchases",\s*dataEntryBidPurchasesRoutes\)/);
  assert.match(route, /router\.get\("\/packages"/);
  assert.match(route, /Package\.find\(\{\s*isActive:\s*true\s*\}\)/);
  assert.match(route, /\.sort\(\{\s*bids:\s*1\s*\}\)/);
  assert.match(model, /mongoose\.model\("DataEntryBidPackage"/);
});