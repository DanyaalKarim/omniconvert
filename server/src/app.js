/**
 * server/src/app.js
 * Express application factory. Dependencies (config, database pool, health checks) are
 * injected so the app can be tested against a throwaway database. Feature routers:
 *   Phase 2 → /api/v1/auth, /api/v1/account    Phase 3 → /api/v1/files
 *   Phase 4 → /api/v1/tools/:slug/tasks, /api/v1/tasks, /api/v1/history
 *   Phase 5 → /api/v1/tools (catalogue)
 *   Phase 13 → /api/v1/tasks/:id/share, /api/v1/shares/:token, /api/v1/auth/google/*
 *   Phase 14 → /api/v1/billing/*
 */

const express = require('express');
const { createProxiedClient } = require('./middleware/proxiedClient');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const requestLogger = require('./middleware/requestLogger');
const { createRateLimiters } = require('./middleware/rateLimits');
const { createOriginCheck } = require('./middleware/originCheck');
const { createIdentify, createEnsureGuestSession } = require('./middleware/authMiddleware');
const { createHealthRouter } = require('./routes/healthRoutes');
const { createAuthRouter } = require('./routes/authRoutes');
const { createFileRouter } = require('./routes/fileRoutes');
const { createTaskRouter } = require('./routes/taskRoutes');
const { createToolRouter } = require('./routes/toolRoutes');
const { createShareRouter } = require('./routes/shareRoutes');
const { createBillingRouter } = require('./routes/billingRoutes');
const {
  createBillingController,
  createBillingProvider,
} = require('./controllers/billingController');
const { notFound, errorHandler } = require('./middleware/errorHandler');

/**
 * @param {object} deps
 * @param {object} deps.config      Validated config (src/config/env.js)
 * @param {import('pg').Pool} [deps.db]  Database pool; feature routes are mounted only with one
 * @param {object} [deps.storage]   Object storage (src/services/storageService.js); uploads
 *                                  answer 503 STORAGE_NOT_CONFIGURED without it
 * @param {object} [deps.queue]     Task queue (src/services/queueService.js); tasks answer 503
 *                                  without it
 * @param {object} [deps.checks]    Health checks
 * @param {object} [deps.rateLimits] Overrides, e.g. { authPerMinute } (tests)
 * @param {object} [deps.rateLimitRedis] Redis for shared auth/upload limits (memory without it)
 * @param {object} [deps.googleClient] Google sign-in client (tests pass a stand-in)
 * @param {object} [deps.billingProvider] Payment provider (default: from config.billing)
 * @param {(app: express.Express, helpers: object) => void} [deps.extendRoutes] Test hook
 */
function createApp({
  config,
  db,
  storage,
  queue,
  checks = {},
  rateLimits = {},
  rateLimitRedis,
  googleClient,
  billingProvider,
  extendRoutes,
}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy ?? 0);
  // Before the rate limiters: the website proxy may vouch for the visitor's address.
  app.use(createProxiedClient(config));

  const limiters = createRateLimiters(rateLimits, { redis: rateLimitRedis });

  app.use(requestLogger);
  // SRS NFR-SEC-02. The API only returns JSON, so its pages may load nothing and be framed nowhere.
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] },
      },
    })
  );
  app.use(cors({ origin: config.clientUrl, credentials: true })); // SRS FR-SYS-05
  app.use(limiters.global);

  // The payment webhook is verified against the exact bytes received, so it is read raw,
  // before the JSON parser. It carries no cookies and no Origin (server-to-server).
  const billing = db
    ? createBillingController({
        db,
        config,
        provider: billingProvider === undefined ? createBillingProvider(config) : billingProvider,
      })
    : null;
  if (billing) {
    app.post(
      '/api/v1/billing/webhook',
      express.raw({ type: '*/*', limit: '1mb' }),
      (req, res, next) => billing.webhook(req, res).catch(next)
    );
  }

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(createOriginCheck(config));

  const v1 = express.Router();
  v1.use(createHealthRouter(checks));

  if (db) {
    v1.use(createIdentify({ db, config }));
    const ensureGuestSession = createEnsureGuestSession({ db, config });
    v1.use(createToolRouter());
    v1.use(createAuthRouter({ db, config, storage, authLimiter: limiters.auth, googleClient }));
    v1.use(createFileRouter({ db, storage, ensureGuestSession, uploadLimiter: limiters.uploads }));
    v1.use(
      createTaskRouter({
        db,
        storage,
        queue,
        config,
        ensureGuestSession,
        taskLimiter: limiters.uploads,
      })
    );
    v1.use(createShareRouter({ db, storage, config, publicLimiter: limiters.uploads }));
    v1.use(createBillingRouter({ billing }));
    extendRoutes?.(v1, { ensureGuestSession });
  }

  app.use('/api/v1', v1); // SRS DC-2: every route is versioned

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
