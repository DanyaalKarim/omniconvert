/**
 * server/src/routes/healthRoutes.js
 * GET /api/v1/health (SRS FR-SYS-01, CR-04).
 * 200 when the database is reachable and storage and the queue are not failing; otherwise 503.
 * Dependency error details go to the log only, never to the response.
 */

const express = require('express');

async function runCheck(check, name, log) {
  if (typeof check !== 'function') return 'not_configured';
  try {
    await check();
    return 'connected';
  } catch (err) {
    log.error({ dependency: name, err: err.message }, 'health check failed');
    return 'unavailable';
  }
}

function createHealthRouter({ checkDatabase, checkStorage, checkQueue } = {}) {
  const router = express.Router();

  router.get('/health', async (req, res) => {
    const [database, storage, queue] = await Promise.all([
      runCheck(checkDatabase, 'database', req.log),
      runCheck(checkStorage, 'storage', req.log),
      runCheck(checkQueue, 'queue', req.log),
    ]);
    const healthy =
      database === 'connected' && storage !== 'unavailable' && queue !== 'unavailable';

    res.status(healthy ? 200 : 503).json({
      success: healthy,
      message: healthy
        ? 'OmniConvert API is running'
        : 'OmniConvert API is running, but a dependency is unavailable',
      database,
      storage,
      queue,
    });
  });

  return router;
}

module.exports = { createHealthRouter };
