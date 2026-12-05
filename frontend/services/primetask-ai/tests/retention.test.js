import test from "node:test";
import assert from "node:assert/strict";
import { expiryLabel, isExpired, RETENTION_NOTICE } from "../scripts/retention.js";
import { visibleConversations } from "../scripts/history.js";

test("retention notice clearly describes the three-day inactivity policy", () => {
  assert.equal(RETENTION_NOTICE, "Your conversations are automatically deleted after 3 days of inactivity.");
});

test("expiry labels use UTC timestamps and expired rows are omitted", () => {
  const now = Date.UTC(2026, 0, 1, 0, 0);
  assert.equal(expiryLabel(new Date(now + 18 * 3600000).toISOString(), now), "Expires in 18 hours");
  assert.equal(isExpired({ expiresAt: new Date(now - 1).toISOString() }, now), true);
  assert.deepEqual(visibleConversations({ conversations: [
    { id: "live", expiresAt: new Date(now + 1000).toISOString() },
    { id: "old", expiresAt: new Date(now - 1000).toISOString() }
  ] }, now).map(row => row.id), ["live"]);
});

test("history filter safely ignores invalid records and tolerates unknown expiry", () => {
  assert.deepEqual(visibleConversations({ conversations: [null, {}, { id: "no-expiry" }] }).map(row => row.id), ["no-expiry"]);
});