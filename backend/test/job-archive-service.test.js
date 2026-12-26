"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  archiveFields,
  durationFor,
  publicAvailabilityFilter,
  dueFilter,
  normalizeService,
  DEFINITIONS
} = require("../src/services/jobArchiveService");

test("archive duration fields persist a 30-minute deadline", () => {
  const publishedAt = new Date("2026-12-25T12:00:00.000Z");
  const fields = archiveFields({ publishedAt, durationMinutes: 30 });
  assert.equal(fields.archiveAt.toISOString(), "2026-12-25T12:30:00.000Z");
  assert.equal(fields.archiveDurationMinutes, 30);
  assert.equal(fields.archiveStatus, "active");
});

test("category duration overrides global duration", () => {
  const config = {
    globalDefaultDurationMinutes: 1440,
    categoryDurations: [{ service: "data-entry", category: "research", durationMinutes: 30 }]
  };
  assert.equal(durationFor({ service: "data-entry", category: "research", config }), 30);
  assert.equal(durationFor({ service: "data-entry", category: "spreadsheet", config }), 1440);
});

test("availability and due filters exclude archived jobs and preserve assignment guards", () => {
  const now = new Date("2026-12-25T12:00:00.000Z");
  const available = publicAvailabilityFilter(DEFINITIONS["data-entry"], now);
  const due = dueFilter(DEFINITIONS["data-entry"], now);
  assert.deepEqual(available.assignedUserId, null);
  assert.deepEqual(available.archiveStatus, { $ne: "archived" });
  assert.equal(Array.isArray(available.$or), true);
  assert.deepEqual(due.archiveAt, { $type: "date", $lte: now });
});

test("service aliases normalize to the existing job domains", () => {
  assert.equal(normalizeService("academic"), "academic-writing");
  assert.equal(normalizeService("notes"), "note-taking");
  assert.throws(() => normalizeService("unknown"), /Unsupported job service/);
});