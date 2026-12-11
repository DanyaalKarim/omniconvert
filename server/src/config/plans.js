/**
 * server/src/config/plans.js
 * Plan limits — the authoritative values from OC-SRS-001 v1.1 §3.9.1.
 * Kept as configuration (not scattered through the code) so they can change without a
 * rewrite; every limit check reads from here.
 */

const MB = 1024 * 1024;

// Split works on one document at a time on every plan (its page ranges belong to one file).
// Office conversions take one document at a time below Premium (T12–T14: "batch Premium").
const OFFICE_SINGLE = Object.freeze({
  'word-to-pdf': 1,
  'excel-to-pdf': 1,
  'powerpoint-to-pdf': 1,
});

// Tools whose settings belong to one document (marked areas, page order, form answers…), and
// Compare, which always takes exactly two files: the same on every plan.
const ONE_DOCUMENT = Object.freeze({
  'split-pdf': 1,
  'organize-pdf': 1,
  'page-numbers': 1,
  'watermark-pdf': 1,
  'repair-pdf': 1,
  'crop-pdf': 1,
  'edit-pdf': 1,
  'pdf-forms': 1,
  'redact-pdf': 1,
  'compare-pdf': 2,
  'sign-pdf': 1,
  'translate-pdf': 1,
});

const PLAN_LIMITS = Object.freeze({
  guest: Object.freeze({
    maxFileBytes: 25 * MB,
    maxTaskBytes: 80 * MB,
    maxFilesPerTask: 20,
    maxFilesPerTaskByTool: Object.freeze({
      'image-to-pdf': 30,
      'scan-to-pdf': 30,
      ...ONE_DOCUMENT,
      ...OFFICE_SINGLE,
    }),
    tasksPer24h: 10,
    concurrentTasks: 1,
    processingTimeoutSeconds: 120,
    historyDays: 0, // current session only
    shareLinks: false,
  }),
  free: Object.freeze({
    maxFileBytes: 50 * MB,
    maxTaskBytes: 200 * MB,
    maxFilesPerTask: 30,
    maxFilesPerTaskByTool: Object.freeze({ ...ONE_DOCUMENT, ...OFFICE_SINGLE }),
    tasksPer24h: 30,
    concurrentTasks: 2,
    processingTimeoutSeconds: 120,
    historyDays: 30,
    shareLinks: true,
  }),
  premium: Object.freeze({
    maxFileBytes: 500 * MB,
    maxTaskBytes: 2048 * MB,
    maxFilesPerTask: 200,
    maxFilesPerTaskByTool: Object.freeze({ ...ONE_DOCUMENT }),
    tasksPer24h: 1000, // "unlimited", fair use
    concurrentTasks: 5,
    processingTimeoutSeconds: 600,
    historyDays: 365,
    shareLinks: true,
  }),
});

/** Returns the limits for 'guest', 'free' or 'premium'. */
function limitsFor(tier) {
  const limits = PLAN_LIMITS[tier];
  if (!limits) throw new Error(`Unknown plan tier: ${tier}`);
  return limits;
}

/**
 * Premium prices (SRS A-5, OI-5): placeholders until the owner confirms them. Shown on the
 * Pricing page; the amount actually charged is set on the provider's price objects.
 */
const PREMIUM_PRICES = Object.freeze({
  currency: 'USD',
  month: Object.freeze({ amount: 7, perMonth: 7, label: '$7 / month' }),
  year: Object.freeze({ amount: 60, perMonth: 5, label: '$60 / year ($5 / month)' }),
});

module.exports = { PLAN_LIMITS, PREMIUM_PRICES, limitsFor };
