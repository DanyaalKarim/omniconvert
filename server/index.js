/**
 * server/index.js
 * OmniConvert API — process entry point.
 *   1. Validate configuration (refuse to start if anything required is missing).
 *   2. Create the database pool and the Express app.
 *   3. Listen, and shut down gracefully on SIGINT/SIGTERM (SRS FR-SYS-07).
 */

const { loadConfig, ConfigurationError } = require('./src/config/env');

let config;
try {
  config = loadConfig();
} catch (err) {
  if (err instanceof ConfigurationError) {
    console.error(`[config] ${err.message}`);
    process.exit(1);
  }
  throw err;
}

const { initErrorTracking, flushErrorTracking } = require('./src/utils/errorTracking');

// First, so failures during start-up are reported too (NFR-OBS-03).
initErrorTracking({ dsn: config.sentryDsn, environment: config.nodeEnv, service: 'api' });

const logger = require('./src/utils/logger');
const { createPool, testConnection } = require('./src/config/db');
const { createApp } = require('./src/app');
const { createStorage, isStorageConfigured } = require('./src/services/storageService');
const { createTaskQueue } = require('./src/services/queueService');
const { createRateLimitRedis } = require('./src/middleware/rateLimits');

const pool = createPool(config.databaseUrl);
const storage = isStorageConfigured(config.storage) ? createStorage(config.storage) : null;
const queue = config.redisUrl ? createTaskQueue(config.redisUrl) : null;
// Shared sign-in and upload limits across API instances (Phase 10); memory without Redis.
const rateLimitRedis = config.redisUrl ? createRateLimitRedis(config.redisUrl) : null;
const app = createApp({
  config,
  db: pool,
  storage,
  queue,
  rateLimitRedis,
  checks: {
    checkDatabase: () => testConnection(pool),
    checkStorage: storage ? () => storage.check() : undefined,
    checkQueue: queue ? () => queue.check() : undefined,
    // Without storage settings the health check reports "not_configured".
  },
});

if (config.notYetConfigured.length > 0) {
  logger.warn(
    { variables: config.notYetConfigured },
    'Not configured yet (required in production; added in later phases)'
  );
}

const server = app.listen(config.port, () => {
  logger.info(`OmniConvert API listening on http://localhost:${config.port} (${config.nodeEnv})`);
});

// Free hosting (DEPLOYMENT.md §A): no separate worker service, so the worker runs inside this
// process. It reads the same environment and handles its own shutdown on SIGTERM.
if (process.env.EMBEDDED_WORKER === 'true') {
  require('../worker/index.js');
  logger.info('Worker running inside the API process (EMBEDDED_WORKER)');
}

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received — shutting down`);
  server.close(async () => {
    await queue?.close().catch(() => {});
    rateLimitRedis?.disconnect();
    await pool.end().catch(() => {});
    await flushErrorTracking().catch(() => {});
    // The embedded worker exits the process itself once its jobs are done.
    if (process.env.EMBEDDED_WORKER !== 'true') process.exit(0);
  });
  // Bounded grace period (longer when the embedded worker may be finishing a job).
  setTimeout(() => process.exit(0), process.env.EMBEDDED_WORKER === 'true' ? 30000 : 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports = app;
