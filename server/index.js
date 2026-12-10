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

const logger = require('./src/utils/logger');
const { createPool, testConnection } = require('./src/config/db');
const { createApp } = require('./src/app');
const { createStorage, isStorageConfigured } = require('./src/services/storageService');
const { startExpiryScheduler } = require('./src/jobs/expiryScheduler');

const pool = createPool(config.databaseUrl);
const storage = isStorageConfigured(config.storage) ? createStorage(config.storage) : null;
const app = createApp({
  config,
  db: pool,
  storage,
  checks: {
    checkDatabase: () => testConnection(pool),
    checkStorage: storage ? () => storage.check() : undefined,
    // Without storage settings the health check reports "not_configured".
  },
});

if (config.notYetConfigured.length > 0) {
  logger.warn(
    { variables: config.notYetConfigured },
    'Not configured yet (required in production; added in later phases)'
  );
}

// Two-hour retention (FR-STO-03). Moves to the worker's BullMQ schedule in Phase 4.
const retention = storage ? startExpiryScheduler({ db: pool, storage, logger }) : null;

const server = app.listen(config.port, () => {
  logger.info(`OmniConvert API listening on http://localhost:${config.port} (${config.nodeEnv})`);
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received — shutting down`);
  retention?.stop();
  server.close(async () => {
    await pool.end().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref(); // bounded grace period
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports = app;
