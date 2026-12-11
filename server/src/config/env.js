/**
 * server/src/config/env.js
 * Single place where environment variables are loaded and validated (SRS FR-SYS-03, FR-SYS-04).
 *
 * - Loads server/.env (path-anchored, cwd-safe). Hosted platforms inject real env vars instead.
 * - Names a missing variable but NEVER prints its value.
 * - Variables for services that arrive in later phases (object storage, Redis, Gotenberg) are only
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
  'TASK_SECRET_KEY',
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

  for (const key of [
    'JWT_SECRET',
    'GUEST_SESSION_SECRET',
    'JWT_SECRET_PREVIOUS',
    'TASK_SECRET_KEY',
  ]) {
    if (isSet(env[key]) && env[key].length < MIN_SECRET_LENGTH) {
      throw new ConfigurationError(`${key} must be at least ${MIN_SECRET_LENGTH} characters long.`);
    }
  }

  // CLIENT_URL is the only origin the API trusts (CORS, origin check), so it must be exact.
  let clientOrigin;
  try {
    clientOrigin = new URL(env.CLIENT_URL);
  } catch {
    clientOrigin = null;
  }
  if (!clientOrigin || !['http:', 'https:'].includes(clientOrigin.protocol)) {
    throw new ConfigurationError('CLIENT_URL must be a full URL, such as https://omniconvert.app.');
  }
  if (isProduction && clientOrigin.protocol !== 'https:') {
    throw new ConfigurationError('CLIENT_URL must use https:// in production.');
  }

  if (env.JWT_SECRET === env.GUEST_SESSION_SECRET) {
    throw new ConfigurationError('JWT_SECRET and GUEST_SESSION_SECRET must be different values.');
  }
  if (
    isSet(env.TASK_SECRET_KEY) &&
    [env.JWT_SECRET, env.GUEST_SESSION_SECRET].includes(env.TASK_SECRET_KEY)
  ) {
    throw new ConfigurationError('TASK_SECRET_KEY must be different from the other secrets.');
  }

  const port = Number(env.PORT) || 3000;

  // Public address of this API, for links that leave the site (Google's redirect back).
  const apiPublicUrl = (env.API_PUBLIC_URL || `http://localhost:${port}`).replace(/\/+$/, '');
  let apiOrigin;
  try {
    apiOrigin = new URL(apiPublicUrl);
  } catch {
    apiOrigin = null;
  }
  if (!apiOrigin || !['http:', 'https:'].includes(apiOrigin.protocol)) {
    throw new ConfigurationError(
      'API_PUBLIC_URL must be a full URL, such as https://api.omniconvert.app.'
    );
  }
  if (isProduction && isSet(env.GOOGLE_CLIENT_ID) && apiOrigin.protocol !== 'https:') {
    throw new ConfigurationError('API_PUBLIC_URL must use https:// in production.');
  }

  // FR-AUTH-12: Google sign-in is on only when both values are present.
  if (isSet(env.GOOGLE_CLIENT_ID) !== isSet(env.GOOGLE_CLIENT_SECRET)) {
    throw new ConfigurationError('Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither.');
  }
  if (isProduction && isSet(env.GOOGLE_CLIENT_ID) && !isSet(env.API_PUBLIC_URL)) {
    throw new ConfigurationError('API_PUBLIC_URL is required for Google sign-in in production.');
  }

  // FR-PLN-04/05: Paddle when its keys are set; a local stand-in ("mock") in development only.
  const billingProvider =
    env.BILLING_PROVIDER || (isSet(env.PADDLE_API_KEY) ? 'paddle' : isProduction ? '' : 'mock');
  if (!['paddle', 'mock', ''].includes(billingProvider)) {
    throw new ConfigurationError('BILLING_PROVIDER must be "paddle" or "mock".');
  }
  if (billingProvider === 'mock' && isProduction) {
    throw new ConfigurationError('BILLING_PROVIDER=mock is for development only.');
  }
  const paddleKeys = [
    'PADDLE_API_KEY',
    'PADDLE_WEBHOOK_SECRET',
    'PADDLE_PRICE_MONTHLY',
    'PADDLE_PRICE_YEARLY',
  ];
  if (billingProvider === 'paddle') {
    const missingPaddle = paddleKeys.filter((key) => !isSet(env[key]));
    if (missingPaddle.length > 0) {
      throw new ConfigurationError(`Paddle billing needs: ${missingPaddle.join(', ')}.`);
    }
  }
  const paddleEnvironment = env.PADDLE_ENVIRONMENT || 'sandbox';
  if (!['sandbox', 'production'].includes(paddleEnvironment)) {
    throw new ConfigurationError('PADDLE_ENVIRONMENT must be "sandbox" or "production".');
  }
  // Number of reverse proxies in front of the API (e.g. 1 behind a load balancer); 0 = none.
  // Needed so req.ip is the real client address for rate limits and guest limits.
  const trustProxy = Number.parseInt(env.TRUST_PROXY ?? '0', 10);
  if (!Number.isInteger(trustProxy) || trustProxy < 0) {
    throw new ConfigurationError('TRUST_PROXY must be a whole number (0 when not behind a proxy).');
  }

  return Object.freeze({
    nodeEnv,
    isProduction,
    port,
    trustProxy,
    clientUrl: env.CLIENT_URL,
    databaseUrl: env.DATABASE_URL,
    jwtSecret: env.JWT_SECRET,
    // Optional: the previous secret, still accepted for verification during rotation (NFR-SEC-04).
    jwtSecretPrevious: isSet(env.JWT_SECRET_PREVIOUS) ? env.JWT_SECRET_PREVIOUS : null,
    guestSessionSecret: env.GUEST_SESSION_SECRET,
    storage: Object.freeze({
      endpoint: env.STORAGE_ENDPOINT || null,
      bucket: env.STORAGE_BUCKET || null,
      accessKeyId: env.STORAGE_ACCESS_KEY_ID || null,
      secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY || null,
      // Optional: worked out from Backblaze/AWS endpoints, "auto" otherwise (R2).
      region: env.STORAGE_REGION || null,
    }),
    redisUrl: env.REDIS_URL || null,
    gotenbergUrl: env.GOTENBERG_URL || null,
    // Shared with the website when it forwards /api/v1 from its own address (proxiedClient.js).
    webProxyKey: isSet(env.WEB_PROXY_KEY) ? env.WEB_PROXY_KEY : null,
    // Seals passwords for Protect / Unlock PDF on their way to the worker (utils/secretBox.js).
    taskSecretKey: isSet(env.TASK_SECRET_KEY) ? env.TASK_SECRET_KEY : null,
    apiPublicUrl,
    google: isSet(env.GOOGLE_CLIENT_ID)
      ? Object.freeze({ clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET })
      : null,
    billing: billingProvider
      ? Object.freeze({
          provider: billingProvider,
          paddle:
            billingProvider === 'paddle'
              ? Object.freeze({
                  apiKey: env.PADDLE_API_KEY,
                  webhookSecret: env.PADDLE_WEBHOOK_SECRET,
                  environment: paddleEnvironment,
                  prices: Object.freeze({
                    month: env.PADDLE_PRICE_MONTHLY,
                    year: env.PADDLE_PRICE_YEARLY,
                  }),
                })
              : null,
        })
      : null,
    // NFR-OBS-03: error tracking is on only when a DSN is set.
    sentryDsn: isSet(env.SENTRY_DSN) ? env.SENTRY_DSN : null,
    // Names only (never values) of later-phase variables still unset in development.
    notYetConfigured: isProduction ? [] : REQUIRED_IN_PRODUCTION.filter((key) => !isSet(env[key])),
  });
}

module.exports = { loadConfig, ConfigurationError };
