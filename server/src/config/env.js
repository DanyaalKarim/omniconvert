/**
 * server/src/config/env.js
 * Single place where environment variables are loaded and validated (SRS FR-SYS-03, FR-SYS-04).
 *
 * - Loads server/.env (path-anchored, cwd-safe). Hosted platforms inject real env vars instead.
 * - Names a missing variable but NEVER prints its value.
 * - Variables for services that arrive in later phases (R2, Redis, Gotenberg) are only
 *   mandatory in production; in development they produce a warning instead.
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });

class ConfigurationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigurationError';
  }
}

const REQUIRED_ALWAYS = ['DATABASE_URL', 'JWT_SECRET', 'CLIENT_URL', 'GUEST_SESSION_SECRET'];
const REQUIRED_IN_PRODUCTION = [
  'STORAGE_ENDPOINT',
  'STORAGE_BUCKET',
  'STORAGE_ACCESS_KEY_ID',
  'STORAGE_SECRET_ACCESS_KEY',
  'REDIS_URL',
  'GOTENBERG_URL',
];
const MIN_SECRET_LENGTH = 32;

const isSet = (value) => typeof value === 'string' && value.trim() !== '';

/**
 * Validates the environment and returns a frozen config object.
 * @param {NodeJS.ProcessEnv} env - defaults to process.env (injectable for tests)
 * @throws {ConfigurationError}
 */
function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const isProduction = nodeEnv === 'production';

  const required = isProduction ? [...REQUIRED_ALWAYS, ...REQUIRED_IN_PRODUCTION] : REQUIRED_ALWAYS;
  const missing = required.filter((key) => !isSet(env[key]));
  if (missing.length > 0) {
    throw new ConfigurationError(
      `Missing required environment variable(s): ${missing.join(', ')}. ` +
        'Copy server/.env.example to server/.env and fill them in.'
    );
  }

  for (const key of ['JWT_SECRET', 'GUEST_SESSION_SECRET']) {
    if (env[key].length < MIN_SECRET_LENGTH) {
      throw new ConfigurationError(`${key} must be at least ${MIN_SECRET_LENGTH} characters long.`);
    }
  }

  const port = Number(env.PORT) || 3000;

  return Object.freeze({
    nodeEnv,
    isProduction,
    port,
    clientUrl: env.CLIENT_URL,
    databaseUrl: env.DATABASE_URL,
    jwtSecret: env.JWT_SECRET,
    guestSessionSecret: env.GUEST_SESSION_SECRET,
    storage: Object.freeze({
      endpoint: env.STORAGE_ENDPOINT || null,
      bucket: env.STORAGE_BUCKET || null,
      accessKeyId: env.STORAGE_ACCESS_KEY_ID || null,
      secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY || null,
    }),
    redisUrl: env.REDIS_URL || null,
    gotenbergUrl: env.GOTENBERG_URL || null,
    // Names only (never values) of later-phase variables still unset in development.
    notYetConfigured: isProduction ? [] : REQUIRED_IN_PRODUCTION.filter((key) => !isSet(env[key])),
  });
}

module.exports = { loadConfig, ConfigurationError };
