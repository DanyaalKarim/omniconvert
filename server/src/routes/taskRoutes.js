/**
 * server/src/routes/taskRoutes.js
 * Task and history endpoints (SRS §6.2.1).
 */

const express = require('express');
const { validateBody } = require('../middleware/validate');
const { requireUser } = require('../middleware/authMiddleware');
const { createTaskSchema } = require('../validators/taskValidators');
const { createTaskController } = require('../controllers/taskController');

function createTaskRouter({ db, storage, queue, config, ensureGuestSession, taskLimiter }) {
  const router = express.Router();
  const tasks = createTaskController({ db, storage, queue, config });

  router.post(
    '/tools/:slug/tasks',
    taskLimiter,
    tasks.requireTaskTool,
    ensureGuestSession,
    validateBody(createTaskSchema),
    tasks.create
  );
  router.get('/tasks/:id', tasks.show);
  router.get('/tasks/:id/download', tasks.download);
  router.delete('/tasks/:id', tasks.remove);

  router.get('/history', requireUser, tasks.history);
  router.delete('/history', requireUser, tasks.clearHistory);
  router.delete('/history/:id', requireUser, tasks.removeHistoryRow);

  return router;
}

module.exports = { createTaskRouter };
