/**
 * server/src/app.js
 * Express application factory. Dependencies (config, health checks) are injected so the
 * app can be tested without a real database. Feature routers are mounted here per phase:
 *   Phase 2 → /api/v1/auth    Phase 3 → /api/v1/files    Phase 4 → /api/v1/tasks, /history
 */

const express = require('express');
const cors = require('cors');
const requestLogger = require('./middleware/requestLogger');
const { createHealthRouter } = require('./routes/healthRoutes');
const { notFound, errorHandler } = require('./middleware/errorHandler');

function createApp({ config, checks = {} }) {
  const app = express();
  app.disable('x-powered-by');

  app.use(requestLogger);
  app.use(cors({ origin: config.clientUrl, credentials: true })); // SRS FR-SYS-05
  app.use(express.json({ limit: '1mb' }));

  const v1 = express.Router();
  v1.use(createHealthRouter(checks));
  app.use('/api/v1', v1); // SRS DC-2: every route is versioned

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
