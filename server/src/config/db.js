/**
 * server/src/config/db.js
 * PostgreSQL (Neon) connection pool factory.
 * Configuration is validated by src/config/env.js; this module never reads process.env
 * and never logs the connection string.
 */

const { Pool } = require('pg');
const logger = require('../utils/logger');

/** Creates the shared pool. Neon's pooled endpoint multiplexes, so 10 clients is plenty. */
function createPool(connectionString) {
  const pool = new Pool({
    connectionString,
    ssl: { rejectUnauthorized: true }, // Neon uses a public CA; prevents MITM
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });

  // An idle client can fail (e.g. network drop); without a listener Node would crash.
  pool.on('error', (err) => {
    logger.error({ err: err.message }, '[db] unexpected error on idle PostgreSQL client');
  });

  return pool;
}

/** Read-only smoke test: SELECT 1, always releasing the client. */
async function testConnection(pool) {
  const client = await pool.connect();
  try {
    const res = await client.query('SELECT 1 AS connected');
    if (Number(res.rows[0]?.connected) !== 1) throw new Error('Unexpected result from SELECT 1');
    return { ok: true };
  } finally {
    client.release();
  }
}

module.exports = { createPool, testConnection };
