/**
 * server/src/config/queues.js
 * Queue names and Redis settings shared by the API (producer) and the worker (consumer).
 * SRS NFR-SCA-04: `light` (quick qpdf / pdf-lib / sharp work), `heavy` (page rendering and
 * image recompression, v1) and `office` (LibreOffice through Gotenberg). Each queue has its own
 * worker concurrency, so a slow conversion never holds up a quick merge.
 *
 * Tuned for a small hosted Redis (e.g. Upstash free tier, billed per command): an idle worker
 * blocks for up to 60 s per poll instead of 5 s, and checks for stalled jobs every 5 minutes.
 * New jobs still start immediately, because adding a job wakes the blocked worker.
 */

const QUEUE_NAMES = Object.freeze({
  light: 'omniconvert-light',
  heavy: 'omniconvert-heavy',
  office: 'omniconvert-office',
});

const WORKER_TUNING = Object.freeze({
  drainDelay: 60, // seconds an idle worker blocks waiting for work
  stalledInterval: 5 * 60 * 1000,
  maxStalledCount: 1, // NFR-REL-02: a crashed task is retried once
});

/**
 * Finished jobs are dropped from Redis quickly; PostgreSQL is the record of every task.
 * Jobs that carry sealed secrets are removed the moment they finish (SECRET_JOB_OPTIONS).
 */
const JOB_DEFAULTS = Object.freeze({
  attempts: 1,
  removeOnComplete: { age: 3600, count: 1000 },
  removeOnFail: { age: 24 * 3600, count: 1000 },
});

const SECRET_JOB_OPTIONS = Object.freeze({ removeOnComplete: true, removeOnFail: true });

const MAINTENANCE_JOBS = Object.freeze({
  expire: { name: 'expire-due-files', everyMs: 5 * 60 * 1000 },
  sweep: { name: 'sweep-and-purge', everyMs: 60 * 60 * 1000 },
});

/** ioredis options: BullMQ workers need maxRetriesPerRequest = null. */
const redisOptions = (extra = {}) => ({ maxRetriesPerRequest: null, ...extra });

module.exports = {
  QUEUE_NAMES,
  WORKER_TUNING,
  JOB_DEFAULTS,
  SECRET_JOB_OPTIONS,
  MAINTENANCE_JOBS,
  redisOptions,
};
