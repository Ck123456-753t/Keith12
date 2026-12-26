"use strict";

const mongoose = require("mongoose");
const {
  DEFINITIONS,
  dueFilter,
  archiveJob,
  normalizeService
} = require("./jobArchiveService");

const INTERVAL_MS = 30 * 1000;
const BATCH_SIZE = 50;

function createJobArchiveWorker({
  definitions = DEFINITIONS,
  archive = archiveJob,
  logger = console,
  clock = Date.now,
  sessionFactory = () => mongoose.startSession()
} = {}) {
  let timer = null;
  let running = false;
  let currentRun = null;

  async function processDueJobs() {
    if (running) return { skipped: true, examined: 0, archived: 0, errors: 0 };
    running = true;
    const summary = { examined: 0, archived: 0, errors: 0 };
    try {
      const now = new Date(clock());
      for (const service of Object.keys(definitions)) {
        const definition = definitions[service];
        const due = await definition.model.find(dueFilter(definition, now))
          .sort({ archiveAt: 1, _id: 1 })
          .limit(BATCH_SIZE)
          .select("_id")
          .lean();
        for (const job of due) {
          summary.examined += 1;
          let session = null;
          try {
            session = await sessionFactory();
            let archived;
            if (typeof session.withTransaction === "function") {
              await session.withTransaction(async () => {
                archived = await archive({
                  service: normalizeService(service),
                  jobId: job._id,
                  source: "automatic",
                  reason: "Archive deadline reached.",
                  now,
                  session
                });
              });
            } else {
              archived = await archive({
                service: normalizeService(service),
                jobId: job._id,
                source: "automatic",
                reason: "Archive deadline reached.",
                now
              });
            }
            if (archived) summary.archived += 1;
          } catch (error) {
            summary.errors += 1;
            logger.error("Job archive worker item failed:", String(error?.message || error));
          } finally {
            if (session?.endSession) await session.endSession();
          }
        }
      }
    } catch (error) {
      summary.errors += 1;
      logger.error("Job archive worker failed:", String(error?.message || error));
    } finally {
      running = false;
    }
    return summary;
  }

  function process() {
    if (currentRun) return currentRun;
    currentRun = processDueJobs().finally(() => { currentRun = null; });
    return currentRun;
  }

  function startJobArchiveWorker() {
    if (timer) return;
    logger.info("Job archive worker started.");
    void process();
    timer = setInterval(() => void process(), INTERVAL_MS);
    if (typeof timer.unref === "function") timer.unref();
  }

  async function stopJobArchiveWorker() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (currentRun) await currentRun;
  }

  return { processDueJobs, process, startJobArchiveWorker, stopJobArchiveWorker };
}

const productionWorker = createJobArchiveWorker();

module.exports = { ...productionWorker, createJobArchiveWorker };