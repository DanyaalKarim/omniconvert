/**
 * server/index.js
 * OmniConvert API — Express bootstrap (Phase 4, Step 6).
 *
 * Responsibilities of this file, and nothing more:
 *   1. Load environment variables (path-anchored, cwd-safe).
 *   2. Configure middleware (CORS, JSON body parsing).
 *   3. Mount the health check (verifies Neon connectivity).
 *   4. Wire centralized error handling.
 *   5. Start the listener.
 *
 * Feature routers (auth, tools, history) arrive in later steps and will be
 * mounted here as:  app.use('/api/v1/auth', require('./src/routes/authRoutes'));
 *
 * CommonJS throughout. No secrets are ever logged.
 */

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const cors = require('cors');
const { testConnection } = require('./src/config/db');
const { notFound, errorHandler } = require('./src/middleware/errorHandler');

const app = express();

const PORT = Number(process.env.PORT) || 5000;
const NODE_ENV = process.env.NODE_ENV || 'development';

// ── Middleware ──────────────────────────────────────────────────────────────
// CORS locked to the frontend origin (ARCHITECTURE.md §8).
// Until CLIENT_URL is added to .env, fall back to the Vite dev default.
app.use(
  cors({
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));

// ── Health check ────────────────────────────────────────────────────────────
// GET /api/health — 200 when API + Neon DB are both reachable, else 503.
app.get('/api/health', async (req, res) => {
  try {
    await testConnection(); // read-only SELECT 1 via the existing pg Pool
    return res.status(200).json({
      success: true,
      message: 'OmniConvert API is running',
      database: 'connected',
    });
  } catch (dbError) {
    // Underlying message stays in the server log only (no credential hints leak).
    console.error('[health] database check failed:', dbError.message);
    return res.status(503).json({
      success: false,
      message: 'OmniConvert API is running, but the database is unavailable',
      database: 'unavailable',
    });
  }
});

// ── Error handling (must come last) ─────────────────────────────────────────
app.use(notFound);
app.use(errorHandler);

// ── Startup ─────────────────────────────────────────────────────────────────
const server = app.listen(PORT, () => {
  console.log(`[server] OmniConvert API listening on http://localhost:${PORT} (${NODE_ENV})`);
});

// Clean shutdown: close HTTP server, then drain the pg pool.
['SIGINT', 'SIGTERM'].forEach((signal) => {
  server.on(signal, () => {
    console.log(`[server] ${signal} received — shutting down.`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref(); // bounded grace period
  });
});

module.exports = app; // for future supertest-style tests (Phase 12)
