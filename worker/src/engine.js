/**
 * worker/src/engine.js
 * Runs one task from start to finish (SRS CR-03, FR-CORE-18…24, FR-STO-02/08):
 *   claim it (queued → processing) → download inputs to a private temp folder → run the
 *   tool's processor within the plan's time limit → store outputs for 2 hours → record the
 *   result. The temp folder is always deleted, on success and on failure.
 * Independent of BullMQ, so it can be tested with a database and in-memory storage only.
 */

const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { pipeline } = require('stream/promises');
const { limitsFor } = require('@omniconvert/server/src/config/plans');
const { ProcessingError } = require('./errors');
const { captureError } = require('@omniconvert/server/src/utils/errorTracking');

const RETENTION = "interval '2 hours'";

async function claimTask(db, taskId) {
  // 'processing' is accepted too, so a task whose worker crashed can be retried (NFR-REL-02).
  const { rows } = await db.query(
    `UPDATE history SET status = 'processing', started_at = now(), progress = 5
     WHERE id = $1 AND status IN ('queued', 'processing')
     RETURNING id, tool, user_id, guest_session_id, input_files, options`,
    [taskId]
  );
  return rows[0] || null;
}

async function ownerTier(db, task) {
  if (!task.user_id) return 'guest';
  const { rows } = await db.query('SELECT plan FROM users WHERE id = $1', [task.user_id]);
  return rows[0]?.plan ?? 'free';
}

async function loadInputs(db, task) {
  const ids = task.input_files.map((file) => file.id);
  const { rows } = await db.query(
    `SELECT id, object_key, original_name, mime_type FROM files
     WHERE id = ANY($1::uuid[]) AND task_id = $2 AND deleted_at IS NULL`,
    [ids, task.id]
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  if (byId.size !== ids.length) {
    throw new ProcessingError('INPUT_MISSING', 'Some files were deleted before processing.');
  }
  return ids.map((id) => byId.get(id)); // the user's order (FR-T01-01)
}

/** Rejects after `ms` and aborts `controller`, so the processor can stop its own work too. */
function withTimeout(promise, ms, controller) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(
        new ProcessingError(
          'PROCESSING_TIMEOUT',
          'Processing took too long. Please try again with smaller files.'
        )
      );
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function storeOutputs({ db, storage, task, outputs }) {
  const stored = [];
  const ownerColumn = task.user_id ? 'owner_user_id' : 'owner_guest_session_id';
  const ownerId = task.user_id ?? task.guest_session_id;
  for (const output of outputs) {
    const objectKey = `outputs/${crypto.randomUUID()}`;
    const { size } = await fsp.stat(output.path);
    await storage.putFile(objectKey, output.path, output.mimeType);
    stored.push(objectKey);
    await db.query(
      `INSERT INTO files (${ownerColumn}, task_id, role, object_key, original_name, mime_type,
                          size_bytes, page_count, expires_at)
       VALUES ($1, $2, 'output', $3, $4, $5, $6, $7, now() + ${RETENTION})`,
      [ownerId, task.id, objectKey, output.name, output.mimeType, size, output.pageCount ?? null]
    );
    output.sizeBytes = size;
  }
  return stored;
}

/**
 * @returns {Promise<{status: 'success'|'failed'|'skipped', code?: string}>}
 */
/**
 * @param {object} [secrets] passwords opened from the queue job (never stored); given to the
 *   processor next to the task's stored options
 */
async function processTask({
  db,
  storage,
  processors,
  taskId,
  logger,
  timeoutMs: timeoutOverride,
  secrets = {},
}) {
  const task = await claimTask(db, taskId);
  if (!task) return { status: 'skipped' }; // deleted, cancelled or already finished

  const log = logger?.child({ taskId, tool: task.tool });
  const workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'omniconvert-task-'));
  let storedKeys = [];
  const setProgress = (progress) =>
    db.query(`UPDATE history SET progress = $2 WHERE id = $1 AND status = 'processing'`, [
      taskId,
      progress,
    ]);

  try {
    const processor = processors[task.tool];
    if (!processor) throw new ProcessingError('TOOL_NOT_AVAILABLE', 'This tool is not available.');
    const timeoutMs =
      timeoutOverride ?? limitsFor(await ownerTier(db, task)).processingTimeoutSeconds * 1000;

    const inputs = [];
    for (const [index, file] of (await loadInputs(db, task)).entries()) {
      const localPath = path.join(workDir, `input-${index}`);
      await pipeline(
        await storage.getObjectStream(file.object_key),
        fs.createWriteStream(localPath)
      );
      inputs.push({ path: localPath, name: file.original_name, mimeType: file.mime_type });
    }
    await setProgress(10);

    const controller = new AbortController();
    const result = await withTimeout(
      processor({
        inputs,
        options: { ...task.options, ...secrets },
        workDir,
        onProgress: setProgress,
        signal: controller.signal,
      }),
      timeoutMs,
      controller
    );
    // Processors return { outputs, engine, fidelity? }; a bare list is accepted too.
    const {
      outputs,
      engine = null,
      fidelity = null,
    } = Array.isArray(result) ? { outputs: result } : result;
    await setProgress(90);

    storedKeys = await storeOutputs({ db, storage, task, outputs });
    await db.query(
      `UPDATE history SET status = 'success', progress = 100, finished_at = now(),
              output_filename = $2, output_size_kb = $3, output_count = $4,
              engine = $5, fidelity = $6, expires_at = now() + ${RETENTION}
       WHERE id = $1`,
      [
        taskId,
        outputs[0].name,
        Math.ceil(outputs[0].sizeBytes / 1024),
        outputs.length,
        engine,
        fidelity ? JSON.stringify(fidelity) : null,
      ]
    );
    log?.info({ outputs: outputs.length }, 'task succeeded');
    return { status: 'success' };
  } catch (err) {
    const known = err instanceof ProcessingError;
    const code = known ? err.code : 'PROCESSING_FAILED';
    const message = known
      ? err.message
      : 'Something went wrong while processing. Please try again.';
    if (known) log?.warn({ code }, 'task failed');
    else {
      log?.error({ err: err.message }, 'task failed unexpectedly');
      captureError(err, { taskId }); // NFR-OBS-03: never the file names or options
    }

    for (const key of storedKeys) await storage.deleteObject(key).catch(() => {});
    await db.query(
      `UPDATE history SET status = 'failed', error_code = $2, error_message = $3,
              finished_at = now(), expires_at = now() + ${RETENTION}
       WHERE id = $1`,
      [taskId, code, message]
    );
    return { status: 'failed', code };
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }); // FR-STO-08
  }
}

module.exports = { processTask };
