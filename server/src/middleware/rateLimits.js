/**
 * server/src/middleware/rateLimits.js
 * Rate limits (SRS NFR-SEC-06, FR-AUTH-16): auth endpoints 10/min/IP, uploads 60/min/IP,
 * everything 300/min/IP.
 * Over the limit → 429 with Retry-After and the standard error envelope.
 * The in-memory store suits a single API instance; Phase 4 moves it to Redis.
 */

const { rateLimit } = require('express-rate-limit');
const { HttpError } = require('../utils/httpError');

const DEFAULT_LIMITS = Object.freeze({
  authPerMinute: 10,
  uploadsPerMinute: 60,
  globalPerMinute: 300,
});

function createLimiter(limitPerMinute, message) {
  return rateLimit({
    windowMs: 60 * 1000,
    limit: limitPerMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new HttpError(429, 'RATE_LIMITED', message)),
  });
}

function createRateLimiters(overrides = {}) {
  const limits = { ...DEFAULT_LIMITS, ...overrides };
  return {
    global: createLimiter(limits.globalPerMinute, 'Too many requests. Please wait a minute.'),
    uploads: createLimiter(limits.uploadsPerMinute, 'Too many uploads. Please wait a minute.'),
    auth: createLimiter(
      limits.authPerMinute,
      'Too many sign-in attempts. Please wait a minute and try again.'
    ),
  };
}

module.exports = { createRateLimiters, DEFAULT_LIMITS };
