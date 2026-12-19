/**
 * server/src/controllers/taskController.js
 * POST /tools/:slug/tasks, GET /tasks/:id, GET /tasks/:id/download, DELETE /tasks/:id,
 * GET /history, DELETE /history/:id (SRS §6.2.1).
 */

const { HttpError } = require('../utils/httpError');
const { seal } = require('../utils/secretBox');
const { sendSuccess } = require('../utils/respond');
const { streamFile } = require('../utils/download');
const { ownerOf } = require('../services/fileService');
const { hashIp } = require('../services/guestService');
const { TASK_TOOLS, isToolOffline } = require('../config/tools');
const { CATALOGUE, planAllows, requiredPlan } = require('../config/catalogue');
const { historyQuerySchema } = require('../validators/taskValidators');
const {
  createTask,
  abandonTask,
  findOwnedTask,
  liveOutputs,
  toPublicTask,
  deleteTaskFiles,
  listHistory,
  notFound,
} = require('../services/taskService');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function createTaskController({ db, storage, queue, config }) {
  const requireServices = () => {
    if (!storage || !queue) {
      throw new HttpError(503, 'SERVICE_UNAVAILABLE', 'Processing is not available right now.');
    }
  };

  /** The caller's task, or 404 for anything else (NFR-SEC-13). */
  async function ownedTask(req) {
    if (!(req.user || req.guest) || !UUID.test(req.params.id)) throw notFound();
    const task = await findOwnedTask(db, ownerOf(req), req.params.id);
    if (!task) throw notFound();
    return task;
  }

  /** Checked before the body, so an unknown tool is reported as such. */
  function requireTaskTool(req, _res, next) {
    if (!Object.hasOwn(TASK_TOOLS, req.params.slug)) {
      return next(new HttpError(400, 'TOOL_NOT_AVAILABLE', 'This tool is not available yet.'));
    }
    if (isToolOffline(req.params.slug)) {
      return next(
        new HttpError(
          503,
          'TOOL_TEMPORARILY_UNAVAILABLE',
          'This tool is temporarily unavailable: its document engine is not running on this server.'
        )
      );
    }
    const entry = CATALOGUE.find((tool) => tool.slug === req.params.slug);
    const tier = req.user ? req.user.plan : 'guest';
    const needed = requiredPlan(entry);
    if (!planAllows(needed, tier)) {
      const signIn = needed === 'free';
      return next(
        new HttpError(
          signIn ? 401 : 403,
          signIn ? 'AUTH_REQUIRED' : 'PREMIUM_REQUIRED',
          signIn ? 'Please sign in to use this tool.' : 'This tool is part of Premium.',
          { requiredPlan: needed }
        )
      );
    }
    return next();
  }

  async function create(req, res) {
    requireServices();
    const tool = req.params.slug;
    const secretKeys = Object.entries(TASK_TOOLS[tool].options)
      .filter(([, spec]) => spec.type === 'secret' || spec.sealed)
      .map(([key]) => key);
    // Passwords and signatures can only travel sealed; without the key, refuse before anything
    // is recorded.
    if (secretKeys.some((key) => req.body.options?.[key]) && !config.taskSecretKey) {
      throw new HttpError(
        503,
        'SECRETS_NOT_CONFIGURED',
        'This tool is not available right now. Please try again later.'
      );
    }
    const tier = req.user ? req.user.plan : 'guest';
    const created = await createTask({
      db,
      owner: ownerOf(req),
      tier,
      ipHash: hashIp(req.ip, config.guestSessionSecret),
      tool,
      fileIds: req.body.fileIds,
      options: req.body.options,
    });

    try {
      const hasSecrets = Object.keys(created.secrets).length > 0;
      await queue.enqueueTask(TASK_TOOLS[tool].queue, created.task.id, {
        priority: tier === 'premium' ? 1 : 10, // §3.9.1: Premium gets the priority queue
        sealedSecrets: hasSecrets ? seal(created.secrets, config.taskSecretKey) : undefined,
      });
    } catch (err) {
      req.log?.error({ taskId: created.task.id, err: err.message }, 'enqueue failed');
      await abandonTask(db, created);
      throw new HttpError(
        503,
        'QUEUE_UNAVAILABLE',
        'Processing is busy right now. Please try again.'
      );
    }

    req.log?.info({ taskId: created.task.id, tool }, 'task queued');
    sendSuccess(res, { task: toPublicTask(created.task) }, 202);
  }

  async function show(req, res) {
    const task = await ownedTask(req);
    const outputs = task.status === 'success' ? await liveOutputs(db, task.id) : [];
    sendSuccess(res, { task: toPublicTask(task, outputs) });
  }

  /** FR-STO-05/06: streamed through the API after the ownership check. */
  async function download(req, res) {
    requireServices();
    const task = await ownedTask(req);
    if (task.status !== 'success') {
      const code = task.status === 'expired' ? 'TASK_EXPIRED' : 'TASK_NOT_READY';
      throw new HttpError(
        task.status === 'expired' ? 410 : 409,
        code,
        task.status === 'expired'
          ? 'These files were deleted automatically. Run the tool again.'
          : 'This task has no file to download yet.'
      );
    }
    const [output] = await liveOutputs(db, task.id);
    if (!output) {
      throw new HttpError(
        410,
        'TASK_EXPIRED',
        'These files were deleted automatically. Run the tool again.'
      );
    }

    await streamFile(res, storage, output);
  }

  /** Shared by "Delete now" and deleting a history row. */
  async function stopAndDeleteFiles(task) {
    if (task.status === 'processing') {
      throw new HttpError(409, 'TASK_BUSY', 'This task is running. Try again when it finishes.');
    }
    if (task.status === 'queued') {
      const removed = await queue.removeTask(TASK_TOOLS[task.tool]?.queue ?? 'light', task.id);
      if (!removed) {
        throw new HttpError(409, 'TASK_BUSY', 'This task is running. Try again when it finishes.');
      }
    }
    await deleteTaskFiles({ db, storage, task });
  }

  async function remove(req, res) {
    requireServices();
    const task = await ownedTask(req);
    await stopAndDeleteFiles(task);
    await db.query(
      `UPDATE history SET status = CASE WHEN status = 'queued' THEN 'cancelled' ELSE 'expired' END,
              expires_at = now()
       WHERE id = $1 AND status NOT IN ('expired', 'cancelled')`,
      [task.id]
    );
    res.status(204).end();
  }

  async function history(req, res) {
    const parsed = historyQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new HttpError(
        400,
        'VALIDATION_ERROR',
        'Some fields need attention.',
        parsed.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        }))
      );
    }
    const { page, limit } = parsed.data;
    const { rows, total } = await listHistory(db, req.user.id, parsed.data);
    sendSuccess(res, {
      items: rows.map(({ row, outputs }) => toPublicTask(row, outputs)),
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  }

  async function removeHistoryRow(req, res) {
    requireServices();
    const task = await ownedTask(req);
    await stopAndDeleteFiles(task);
    await db.query('DELETE FROM history WHERE id = $1', [task.id]);
    res.status(204).end();
  }

  /** "Clear all history": every finished task and its files. Running tasks are left alone. */
  async function clearHistory(req, res) {
    requireServices();
    const { rows } = await db.query(
      `SELECT * FROM history WHERE user_id = $1 AND status NOT IN ('queued', 'processing')`,
      [req.user.id]
    );
    for (const task of rows) await deleteTaskFiles({ db, storage, task });
    if (rows.length > 0) {
      await db.query('DELETE FROM history WHERE id = ANY($1::uuid[])', [rows.map((t) => t.id)]);
    }
    req.log?.info({ userId: req.user.id, removed: rows.length }, 'history cleared');
    sendSuccess(res, { removed: rows.length });
  }

  return {
    requireTaskTool,
    create,
    show,
    download,
    remove,
    history,
    removeHistoryRow,
    clearHistory,
  };
}

module.exports = { createTaskController };
