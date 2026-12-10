/**
 * worker/src/maintenance.js
 * Retention jobs, run by BullMQ job schedulers on the `light` queue (SRS FR-STO-03, FR-HIS-08).
 */

const {
  expireDueFiles,
  sweepOrphans,
  purgeOldRecords,
  failStuckTasks,
} = require('@omniconvert/server/src/services/expiryService');
const { MAINTENANCE_JOBS } = require('@omniconvert/server/src/config/queues');

const MAINTENANCE_RUNNERS = Object.freeze({
  [MAINTENANCE_JOBS.expire.name]: async (deps) => ({
    ...(await expireDueFiles(deps)),
    ...(await failStuckTasks(deps)),
  }),
  [MAINTENANCE_JOBS.sweep.name]: async (deps) => ({
    ...(await sweepOrphans(deps)),
    ...(await purgeOldRecords(deps)),
  }),
});

module.exports = { MAINTENANCE_RUNNERS };
