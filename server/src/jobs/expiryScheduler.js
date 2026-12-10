/**
 * server/src/jobs/expiryScheduler.js
 * Runs the retention jobs on a timer inside the API process: expiry every 5 minutes, sweep
 * every hour (SRS FR-STO-03). Each job never overlaps itself. Both jobs are idempotent, so
 * Phase 4 can move them to BullMQ repeatable jobs on the worker without changing them.
 */

const { expireDueFiles, sweepOrphans } = require('../services/expiryService');

const FIVE_MINUTES = 5 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

function startExpiryScheduler({ db, storage, logger }) {
  const deps = { db, storage, logger };

  const every = (name, intervalMs, job) => {
    let running = false;
    const run = async () => {
      if (running) return;
      running = true;
      try {
        const result = await job(deps);
        logger.info({ job: name, ...result }, 'retention job finished');
      } catch (err) {
        logger.error({ job: name, err: err.message }, 'retention job failed');
      } finally {
        running = false;
      }
    };
    const timer = setInterval(run, intervalMs);
    timer.unref();
    return { timer, run };
  };

  const expiry = every('expire-due-files', FIVE_MINUTES, expireDueFiles);
  const sweep = every('sweep-orphans', ONE_HOUR, sweepOrphans);
  expiry.run(); // catch up straight away after a restart

  return {
    stop() {
      clearInterval(expiry.timer);
      clearInterval(sweep.timer);
    },
  };
}

module.exports = { startExpiryScheduler };
