/**
 * server/src/middleware/rateLimits.js
 * Rate limits (SRS NFR-SEC-06, FR-AUTH-16): auth endpoints 10/min/IP, uploads 60/min/IP,
 * everything 300/min/IP.
 * Over the limit → 429 with Retry-After and the standard error envelope.
 *
 * Where the counts live (Phase 10):
 *   - auth and uploads: in Redis when it is configured, so every API instance shares one count
 *     and a restart does not reset it. If Redis cannot be reached the request is let through
 *     (and logged) rather than locking everyone out.
 *   - the general limit: in each instance's memory. It is a coarse flood guard hit by every
 *     request (including progress polling), so keeping it out of Redis saves commands.
 */

const IORedis = require('ioredis');
const { rateLimit } = require('express-rate-limit');
const { RedisStore } = require('rate-limit-redis');
const { HttpError } = require('../utils/httpError');
const logger = require('../utils/logger');

const DEFAULT_LIMITS = Object.freeze({
  authPerMinute: 10,
  uploadsPerMinute: 60,
  globalPerMinute: 300,
});

const KEY_PREFIX = 'omniconvert:rate:';

/**
 * A Redis connection for the rate limiters. Commands wait while it connects (so the stores can
 * load their scripts at startup) but fail after one retry when Redis is down, so a request is
 * never held up for long.
 */
function createRateLimitRedis(redisUrl) {
  const connection = new IORedis(redisUrl, { maxRetriesPerRequest: 1, connectTimeout: 5000 });
  connection.on('error', () => {}); // reported by the health check and the queue
  return connection;
}

function createStore(redis, name) {
  if (!redis) return undefined; // memory store
  return new RedisStore({
    prefix: `${KEY_PREFIX}${name}:`,
    sendCommand: (command, ...args) => redis.call(command, ...args),
  });
}

let storeErrorLogged = false;

function createLimiter(limitPerMinute, message, store) {
  return rateLimit({
    windowMs: 60 * 1000,
    limit: limitPerMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    store,
    passOnStoreError: true,
    handler: (_req, _res, next) => next(new HttpError(429, 'RATE_LIMITED', message)),
  });
}

/**
 * @param {object} [overrides] e.g. { authPerMinute } (tests)
 * @param {{ redis?: import('ioredis').Redis }} [shared] Redis for the shared counts
 */
function createRateLimiters(overrides = {}, { redis } = {}) {
  const limits = { ...DEFAULT_LIMITS, ...overrides };
  const auth = createStore(redis, 'auth');
  const uploads = createStore(redis, 'uploads');
  for (const store of [auth, uploads].filter(Boolean)) {
    // Startup script loading: a Redis outage then is logged, never thrown at the process.
    const init = store.init.bind(store);
    store.init = (options) => {
      const loading = Promise.resolve(init(options));
      loading.catch((err) => {
        if (storeErrorLogged) return;
        storeErrorLogged = true;
        logger.warn({ err: err.message }, 'rate-limit store unavailable; limits fail open');
      });
      return loading.catch(() => {});
    };
  }
  return {
    global: createLimiter(limits.globalPerMinute, 'Too many requests. Please wait a minute.'),
    uploads: createLimiter(
      limits.uploadsPerMinute,
      'Too many uploads. Please wait a minute.',
      uploads
    ),
    auth: createLimiter(
      limits.authPerMinute,
      'Too many sign-in attempts. Please wait a minute and try again.',
      auth
    ),
  };
}

module.exports = { createRateLimiters, createRateLimitRedis, DEFAULT_LIMITS, KEY_PREFIX };
