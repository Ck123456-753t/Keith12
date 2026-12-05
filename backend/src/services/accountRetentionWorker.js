"use strict";

const { createAccountRetentionService } = require("./accountRetentionService");

const INTERVAL_MS = 60 * 60 * 1000;
function createAccountRetentionWorker(options = {}) {
  const service = options.service || createAccountRetentionService(options);
  const logger = options.logger || console;
  let timer = null;
  let running = false;

  async function processAccountRetention(now) {
    if (running) return { skipped: true, examined: 0 };
    running = true;
    try {
      const result = await service.processRetention(now || new Date());
      logger.info("Account retention check completed:", JSON.stringify(result));
      return result;
    } catch (error) {
      logger.error("Account retention worker failed:", error.message);
      return { errors: 1 };
    } finally {
      running = false;
    }
  }

  function startAccountRetentionWorker() {
    if (timer) return;
    logger.info("Account retention worker started (UTC timestamps; hourly persistent-state scan).");
    void processAccountRetention();
    timer = setInterval(() => void processAccountRetention(), INTERVAL_MS);
    timer.unref?.();
  }
  function stopAccountRetentionWorker() {
    if (timer) clearInterval(timer);
    timer = null;
  }
  return { processAccountRetention, startAccountRetentionWorker, stopAccountRetentionWorker };
}

const productionWorker = createAccountRetentionWorker();
module.exports = { ...productionWorker, createAccountRetentionWorker };