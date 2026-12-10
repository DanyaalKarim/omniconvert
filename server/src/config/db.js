/**
 * server/src/config/db.js
 * PostgreSQL connection pool for Neon.tech (CommonJS).
 *
 * - Loads environment variables from server/.env (path-anchored, cwd-safe).
 * - Validates required configuration before any connection attempt.
 * - Exposes a reusable pg Pool and a SELECT 1 connection test.
 * - Never logs DATABASE_URL or any credential material.
 */

const path = require('path');
const { Pool } = require('pg');

// Load server/.env regardless of the directory the process is started from.
// In production (hosted envs) variables are injected by the platform,
// so dotenv simply leaves existing process.env values untouched.
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

/**
 * Configuration error that is safe to print: it names the missing variable
 * but never its value.
 */
class ConfigurationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigurationError';
  }
}

const DATABASE_URL = process.env.DATABASE_URL;

if (!DATABASE_URL) {
  throw new ConfigurationError(
    'Missing required environment variable: DATABASE_URL. ' +
      'Create server/.env and set DATABASE_URL to your Neon pooled connection string ' +
      '(see server/.env.example for the template).'
  );
}

/**
 * Reusable connection pool.
 *
 * Neon's pooled endpoint (...-pooler.c-...) already multiplexes client
 * connections server-side, so a modest pool is sufficient and keeps us
 * well under Neon's session limits even when Express is added later.
 */
const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: {
    // Neon serves certificates from a public CA (Amazon root CA), so Node's
    // built-in trust store is enough — no custom CA bundle needed.
    // rejectUnauthorized: true prevents certificate spoofing (MITM) attacks.
    rejectUnauthorized: true,
  },
  max: 10,                         // max clients in the pool
  idleTimeoutMillis: 30000,        // close idle clients after 30s
  connectionTimeoutMillis: 10000,  // fail fast if Neon is unreachable
});

// A pool-level 'error' event fires when an IDLE client fails unexpectedly
// (e.g. network drop). Without a listener, Node would crash the process.
pool.on('error', (err) => {
  console.error('[db] Unexpected error on idle PostgreSQL client:', err.message);
});

/**
 * Connection smoke test: borrows one client, runs `SELECT 1`, and always
 * releases the client back to the pool (finally), even on failure.
 * Read-only — creates/alters nothing.
 *
 * @returns {Promise<{ ok: true }>} resolves when the database is reachable.
 * @throws  Passthrough of the underlying connection/query error.
 */
async function testConnection() {
  let client;
  try {
    client = await pool.connect();
    const res = await client.query('SELECT 1 AS connected');
    if (res.rows[0] && Number(res.rows[0].connected) === 1) {
      return { ok: true };
    }
    throw new Error('Unexpected result from SELECT 1');
  } finally {
    if (client) client.release();
  }
}

module.exports = { pool, testConnection, ConfigurationError };
