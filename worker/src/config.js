/**
 * worker/src/config.js
 * Worker settings. In development the worker reads server/.env (one settings file for the
 * whole project); hosted platforms inject real environment variables instead.
 */

const path = require('path');
require('dotenv').config({
  path: path.join(__dirname, '..', '..', 'server', '.env'),
  quiet: true,
});

class ConfigurationError extends Error {}

const REQUIRED = [
  'DATABASE_URL',
  'REDIS_URL',
  'STORAGE_ENDPOINT',
  'STORAGE_BUCKET',
  'STORAGE_ACCESS_KEY_ID',
  'STORAGE_SECRET_ACCESS_KEY',
];

const optional = (value) => (value && value.trim() !== '' ? value.trim() : null);

/** Translate PDF's service; a Gemini key for AI Summarizer also translates if none is set. */
function translateSettings(env) {
  const provider = optional(env.TRANSLATE_PROVIDER)?.toLowerCase() ?? null;
  if (!provider && optional(env.AI_PROVIDER)?.toLowerCase() === 'gemini') {
    return { provider: 'gemini', apiKey: optional(env.AI_API_KEY), model: optional(env.AI_MODEL) };
  }
  return {
    provider,
    apiKey: optional(env.TRANSLATE_API_KEY),
    model: provider === 'gemini' ? optional(env.AI_MODEL) : null,
  };
}

function loadWorkerConfig(env = process.env) {
  const missing = REQUIRED.filter((key) => !env[key] || env[key].trim() === '');
  if (missing.length > 0) {
    throw new ConfigurationError(
      `Missing required environment variable(s): ${missing.join(', ')}.`
    );
  }
  const positiveInt = (key, fallback) => {
    const value = Number.parseInt(env[key] ?? String(fallback), 10);
    if (!Number.isInteger(value) || value < 1) {
      throw new ConfigurationError(`${key} must be a whole number of 1 or more.`);
    }
    return value;
  };

  return Object.freeze({
    nodeEnv: env.NODE_ENV || 'development',
    databaseUrl: env.DATABASE_URL,
    redisUrl: env.REDIS_URL,
    sentryDsn: env.SENTRY_DSN?.trim() || null,
    gotenbergUrl: env.GOTENBERG_URL || null,
    // Set when GOTENBERG_URL is the light engine (docker/office-light) on a public address.
    officeEngineKey: optional(env.OFFICE_ENGINE_KEY),
    // Optional outside services (placeholders until keys are added): AI Summarizer, Translate
    // PDF and the certificate for Sign PDF. Missing values leave those tools unavailable or, for
    // signing, use a self-signed certificate.
    ai: Object.freeze({
      provider: optional(env.AI_PROVIDER)?.toLowerCase() ?? null,
      apiKey: optional(env.AI_API_KEY),
      model: optional(env.AI_MODEL),
    }),
    translate: Object.freeze(translateSettings(env)),
    signing: Object.freeze({
      p12Base64: optional(env.SIGNING_P12_BASE64),
      p12Password: env.SIGNING_P12_PASSWORD ?? null,
    }),
    // Opens the sealed passwords Protect / Unlock PDF jobs carry; must match the API's value.
    taskSecretKey:
      env.TASK_SECRET_KEY && env.TASK_SECRET_KEY.trim() !== '' ? env.TASK_SECRET_KEY : null,
    storage: Object.freeze({
      endpoint: env.STORAGE_ENDPOINT,
      bucket: env.STORAGE_BUCKET,
      accessKeyId: env.STORAGE_ACCESS_KEY_ID,
      secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY,
      region: env.STORAGE_REGION || null,
    }),
    // How many tasks this worker runs at once on each queue (NFR-SCA-02/04).
    concurrency: Object.freeze({
      light: positiveInt('WORKER_LIGHT_CONCURRENCY', 2),
      heavy: positiveInt('WORKER_HEAVY_CONCURRENCY', 1),
      office: positiveInt('WORKER_OFFICE_CONCURRENCY', 1),
    }),
  });
}

module.exports = { loadWorkerConfig, ConfigurationError };
