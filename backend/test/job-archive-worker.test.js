"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createJobArchiveWorker } = require("../src/services/jobArchiveWorker");

function query(value) {
  return {
    sort() { return this; },
    limit() { return this; },
    select() { return this; },
    lean: async () => value
  };
}

test("archive worker recovers overdue jobs and atomically calls the archive operation", async () => {
  const calls = [];
  const job = { _id: "507f1f77bcf86cd799439011" };
  const model = {
    find(filter) {
      calls.push(filter);
      return query([job]);
    }
  };
  const worker = createJobArchiveWorker({
    definitions: { "data-entry": { model, publicStatuses: ["published"], assignedFilter: { assignedUserId: null } } },
    sessionFactory: async () => ({
      withTransaction: async callback => callback(),
      endSession: async () => {}
    }),
    archive: async options => {
      calls.push(options);
      return { _id: job._id };
    },
    clock: () => new Date("2026-12-25T12:00:00.000Z").getTime(),
    logger: { info() {}, error() {} }
  });
  const result = await worker.processDueJobs();
  assert.equal(result.examined, 1);
  assert.equal(result.archived, 1);
  assert.equal(calls[1].source, "automatic");
  assert.equal(calls[1].jobId, job._id);
});

test("worker coalesces concurrent runs", async () => {
  let calls = 0;
  let release;
  const model = { find: () => query([]) };
  const worker = createJobArchiveWorker({
    definitions: { "data-entry": { model, publicStatuses: ["published"], assignedFilter: {} } },
    archive: async () => { calls += 1; },
    logger: { info() {}, error() {} }
  });
  release = worker.processDueJobs();
  const second = worker.processDueJobs();
  await Promise.all([release, second]);
  assert.equal(calls, 0);
});