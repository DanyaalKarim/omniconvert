/**
 * server/src/config/plans.js
 * Plan limits — the authoritative values from OC-SRS-001 v1.1 §3.9.1.
 * Kept as configuration (not scattered through the code) so they can change without a
 * rewrite; every limit check reads from here.
 */

const MB = 1024 * 1024;

const PLAN_LIMITS = Object.freeze({
  guest: Object.freeze({
    maxFileBytes: 25 * MB,
    maxTaskBytes: 80 * MB,
    maxFilesPerTask: 20,
    // Word → PDF converts one document at a time below Premium (T12: "batch Premium").
    maxFilesPerTaskByTool: Object.freeze({ 'image-to-pdf': 30, 'word-to-pdf': 1 }),
    tasksPer24h: 10,
    concurrentTasks: 1,
    processingTimeoutSeconds: 120,
    historyDays: 0, // current session only
  }),
  free: Object.freeze({
    maxFileBytes: 50 * MB,
    maxTaskBytes: 200 * MB,
    maxFilesPerTask: 30,
    maxFilesPerTaskByTool: Object.freeze({ 'word-to-pdf': 1 }),
    tasksPer24h: 30,
    concurrentTasks: 2,
    processingTimeoutSeconds: 120,
    historyDays: 30,
  }),
  premium: Object.freeze({
    maxFileBytes: 500 * MB,
    maxTaskBytes: 2048 * MB,
    maxFilesPerTask: 200,
    maxFilesPerTaskByTool: Object.freeze({}),
    tasksPer24h: 1000, // "unlimited", fair use
    concurrentTasks: 5,
    processingTimeoutSeconds: 600,
    historyDays: 365,
  }),
});

/** Returns the limits for 'guest', 'free' or 'premium'. */
function limitsFor(tier) {
  const limits = PLAN_LIMITS[tier];
  if (!limits) throw new Error(`Unknown plan tier: ${tier}`);
  return limits;
}

module.exports = { PLAN_LIMITS, limitsFor };
