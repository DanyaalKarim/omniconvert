/**
 * server/src/services/taskService.js
 * Tasks — one run of a tool (SRS FR-CORE-18/24/29, FR-PLN-01/02, FR-HIS-01…04, NFR-SEC-13).
 * Every query is scoped to the caller (a user or a guest session); someone else's task ID
 * behaves exactly like an ID that does not exist.
 */

const { HttpError } = require('../utils/httpError');
const { withTransaction } = require('../utils/transaction');
const { limitsFor } = require('../config/plans');
const { TASK_TOOLS, UPLOAD_TOOLS, FILE_TYPES } = require('../config/tools');
const { MAX_STRUCTURED_BYTES } = require('../config/structured');
const { adoptTwinSessionFiles } = require('./guestService');

const TASK_RETENTION = "interval '2 hours'";
const historyOwnerColumn = (owner) =>
  owner.column === 'owner_user_id' ? 'user_id' : 'guest_session_id';

const notFound = () => new HttpError(404, 'TASK_NOT_FOUND', 'Task not found.');

/** FR-PLN-02: names the limit, the current and allowed values and, where known, the reset time. */
const planLimit = (status, message, limit, current, allowed, resetsAt = null) =>
  new HttpError(status, 'PLAN_LIMIT_EXCEEDED', message, { limit, current, allowed, resetsAt });

async function checkDailyAndConcurrentLimits(client, { owner, tier, ipHash }) {
  const limits = limitsFor(tier);
  const column = historyOwnerColumn(owner);

  const usage = await client.query(
    owner.column === 'owner_user_id'
      ? `SELECT count(*)::int AS used, min(created_at) AS oldest FROM usage_events
         WHERE user_id = $1 AND created_at > now() - interval '24 hours'`
      : // Guests: per session and per IP hash, whichever is higher (FR-GST-03).
        `SELECT greatest(
           (SELECT count(*) FROM usage_events WHERE guest_session_id = $1
              AND created_at > now() - interval '24 hours'),
           (SELECT count(*) FROM usage_events u JOIN guest_sessions g ON g.id = u.guest_session_id
              WHERE g.ip_hash = $2 AND u.created_at > now() - interval '24 hours'))::int AS used,
         (SELECT min(u.created_at) FROM usage_events u JOIN guest_sessions g
            ON g.id = u.guest_session_id
          WHERE (u.guest_session_id = $1 OR g.ip_hash = $2)
            AND u.created_at > now() - interval '24 hours') AS oldest`,
    owner.column === 'owner_user_id' ? [owner.id] : [owner.id, ipHash]
  );
  const { used, oldest } = usage.rows[0];
  if (used >= limits.tasksPer24h) {
    const resetsAt = oldest ? new Date(new Date(oldest).getTime() + 24 * 3600 * 1000) : null;
    throw planLimit(
      429,
      `You have used all ${limits.tasksPer24h} tasks for today. More become available as the day rolls over.`,
      'tasksPer24h',
      used,
      limits.tasksPer24h,
      resetsAt
    );
  }

  const running = await client.query(
    `SELECT count(*)::int AS n FROM history
     WHERE ${column} = $1 AND status IN ('queued', 'processing')`,
    [owner.id]
  );
  if (running.rows[0].n >= limits.concurrentTasks) {
    throw planLimit(
      429,
      'Please wait for your current task to finish before starting another.',
      'concurrentTasks',
      running.rows[0].n,
      limits.concurrentTasks
    );
  }
}

/**
 * Validates the files for the tool and plan, records the task (status `queued`), attaches the
 * files and counts the usage — all in one transaction. The caller enqueues it afterwards.
 */
/**
 * Checks the options against the tool's list (config/tools.js) and fills in defaults.
 * Unknown options and unknown values are refused, so nothing unexpected reaches the worker.
 * @returns {{ options: object, secrets: object }} `options` are stored with the task;
 *   `secrets` (passwords) never are — they travel to the worker sealed in the queue job.
 */
function normalizeOptions(tool, options = {}, fileCount = 0, { prefix = 'options' } = {}) {
  const toolConfig = TASK_TOOLS[tool];
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Some options are not valid.', [
      { field: prefix, message: 'Options must be an object.' },
    ]);
  }
  const specs = toolConfig.options;
  const fileSpecs = toolConfig.fileOptions ?? {};
  const problems = [];
  const problem = (key, message) => problems.push({ field: `${prefix}.${key}`, message });
  for (const key of Object.keys(options)) {
    if (!Object.hasOwn(specs, key) && !Object.hasOwn(fileSpecs, key))
      problem(key, 'Unknown option.');
  }

  const normalized = {};
  const secrets = {};
  // Choices first: a text option may be required only for one choice (e.g. split mode).
  const ordered = Object.entries(specs).sort(([, a], [, b]) =>
    a.type === 'choice' && b.type !== 'choice' ? -1 : 0
  );
  for (const [key, spec] of ordered) {
    const given = options[key];
    if (spec.type === 'choice') {
      const value = given ?? spec.default;
      if (!spec.values.includes(value)) problem(key, `Choose one of: ${spec.values.join(', ')}.`);
      normalized[key] = value;
      continue;
    }

    if (spec.type === 'structured') {
      if (given === undefined || given === null) {
        if (spec.required) problem(key, `${spec.label} is required.`);
        continue;
      }
      if (JSON.stringify(given).length > MAX_STRUCTURED_BYTES) {
        problem(key, `${spec.label} is too large.`);
        continue;
      }
      const parsed = spec.schema.safeParse(given);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const where = issue.path.length
          ? ` (at ${issue.path.map((part) => (typeof part === 'number' ? part + 1 : part)).join(' › ')})`
          : '';
        problem(key, `${issue.message}${where}`);
        continue;
      }
      // Sealed settings (a signature picture) travel like passwords and are never stored.
      if (spec.sealed) secrets[key] = parsed.data;
      else normalized[key] = parsed.data;
      continue;
    }

    const value = typeof given === 'string' ? given.trim() : given;
    const needed =
      spec.required ||
      (spec.requiredWhen && normalized[spec.requiredWhen.option] === spec.requiredWhen.value);
    if (value === undefined || value === null || value === '') {
      if (needed) problem(key, `${spec.label} is required.`);
      continue;
    }
    if (typeof value !== 'string') {
      problem(key, `${spec.label} must be text.`);
      continue;
    }

    if (spec.type === 'text') {
      if (value.length > spec.maxLength || !spec.pattern.test(value)) {
        problem(key, spec.hint ?? `${spec.label} is not valid.`);
      } else if (needed || !spec.requiredWhen) {
        // Page ranges lose their spaces; free text (watermark, search terms) keeps them.
        normalized[key] = spec.keepSpaces ? value : value.replace(/\s+/g, '');
      }
    } else if (spec.type === 'secret') {
      // Passwords are taken as typed (spaces count), only their length is checked.
      const raw = options[key];
      if (raw.length < spec.minLength || raw.length > spec.maxLength) {
        problem(key, `${spec.label} must be ${spec.minLength} to ${spec.maxLength} characters.`);
      } else {
        secrets[key] = raw;
      }
    }
  }

  // Per-file options: one value per file, in file order; stored only when something differs.
  for (const [key, spec] of Object.entries(fileSpecs)) {
    const list = options[key];
    if (list === undefined) continue;
    if (
      !Array.isArray(list) ||
      list.length !== fileCount ||
      !list.every((value) => spec.values.includes(value))
    ) {
      problem(key, `Give one value per file, each one of: ${spec.values.join(', ')}.`);
      continue;
    }
    if (list.some((value) => value !== spec.default)) normalized[key] = list;
  }
  if (
    toolConfig.requireChange &&
    problems.length === 0 &&
    !normalized[toolConfig.requireChange.option]
  ) {
    problem(toolConfig.requireChange.option, toolConfig.requireChange.message);
  }
  // Redact: drawn areas, search words, or both — but not neither.
  if (toolConfig.requireAny && problems.length === 0) {
    const given = toolConfig.requireAny.options.some((key) => {
      const value = normalized[key];
      return Array.isArray(value) ? value.length > 0 : Boolean(value);
    });
    if (!given) problem(toolConfig.requireAny.options[0], toolConfig.requireAny.message);
  }
  if (toolConfig.workflowSteps && problems.length === 0) {
    normalized.steps = normalizeWorkflowSteps(
      toolConfig.workflowSteps,
      normalized.steps,
      fileCount,
      problem
    );
  }

  if (problems.length > 0) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Some options are not valid.', problems);
  }
  return { options: normalized, secrets };
}

/**
 * Checks each workflow step as that tool's own options, and where the tool may stand: Merge
 * first (and only with 2+ files), tools that give non-PDF files last. Passwords are never
 * accepted in a workflow (they would have to be stored with it).
 */
function normalizeWorkflowSteps(allowed, steps, fileCount, problem) {
  return steps.map((step, index) => {
    const where = allowed[step.tool];
    const key = `steps.${index}`;
    if (!where || !TASK_TOOLS[step.tool]) {
      problem(key, `Step ${index + 1}: this tool cannot be used in a workflow.`);
      return step;
    }
    if (where.position === 'first' && index !== 0) {
      problem(
        key,
        `Step ${index + 1}: ${step.tool === 'merge-pdf' ? 'Merge' : 'this tool'} can only be the first step.`
      );
    }
    if (where.position === 'last' && index !== steps.length - 1) {
      problem(
        key,
        `Step ${index + 1}: this tool gives files that are not PDFs, so it must be the last step.`
      );
    }
    if (step.tool === 'merge-pdf' && fileCount < 2) {
      problem(key, 'Add at least 2 PDFs to start with Merge.');
    }
    try {
      const { options, secrets } = normalizeOptions(step.tool, step.options, 1, { prefix: key });
      if (Object.keys(secrets).length > 0) problem(key, 'Workflows cannot use passwords.');
      return { tool: step.tool, options };
    } catch (err) {
      if (err.code !== 'VALIDATION_ERROR') throw err;
      for (const detail of err.details ?? []) problem(detail.field, detail.message);
      return step;
    }
  });
}

/**
 * The highest page a set of page ranges asks for ("1-3,8-" → 8), so it can be checked against
 * the document before the task is queued.
 */
function highestRequestedPage(ranges) {
  return Math.max(
    ...ranges
      .split(',')
      .flatMap((part) => part.split('-'))
      .filter(Boolean)
      .map(Number)
  );
}

async function createTask({ db, owner, tier, ipHash, tool, fileIds, options }) {
  const toolConfig = TASK_TOOLS[tool];
  const { options: taskOptions, secrets } = normalizeOptions(tool, options, fileIds.length);
  const limits = limitsFor(tier);
  const acceptedMime = new Set(UPLOAD_TOOLS[tool].accepts.map((key) => FILE_TYPES[key].mimeType));
  const maxFiles = limits.maxFilesPerTaskByTool[tool] ?? limits.maxFilesPerTask;

  if (new Set(fileIds).size !== fileIds.length) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Each file can be used only once in a task.', [
      { field: 'fileIds', message: 'Duplicate file IDs.' },
    ]);
  }
  if (fileIds.length < toolConfig.minFiles) {
    throw new HttpError(400, 'TOO_FEW_FILES', toolConfig.tooFewHint, {
      min: toolConfig.minFiles,
      given: fileIds.length,
    });
  }
  if (fileIds.length > maxFiles) {
    throw planLimit(
      400,
      `You can use up to ${maxFiles} files per task on your plan.`,
      'maxFilesPerTask',
      fileIds.length,
      maxFiles
    );
  }

  return withTransaction(db, async (client) => {
    // A guest's simultaneous first uploads may sit in a twin session (see guestService).
    if (owner.column === 'owner_guest_session_id') {
      await adoptTwinSessionFiles(client, owner.id, fileIds);
    }
    const { rows } = await client.query(
      `SELECT id, original_name, mime_type, size_bytes, page_count, task_id,
              expires_at <= now() AS expired
       FROM files
       WHERE id = ANY($1::uuid[]) AND ${owner.column} = $2
         AND role = 'input' AND deleted_at IS NULL
       FOR UPDATE`,
      [fileIds, owner.id]
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    const missing = fileIds.filter((id) => !byId.has(id));
    if (missing.length > 0) {
      throw new HttpError(
        404,
        'FILE_NOT_FOUND',
        'Some files are no longer available. Please upload them again.',
        missing.map((fileId) => ({ fileId, reason: 'Not found or already deleted.' }))
      );
    }

    const ordered = fileIds.map((id) => byId.get(id));
    const problems = [];
    for (const file of ordered) {
      if (file.expired)
        problems.push({ file: file.original_name, reason: 'This file has expired.' });
      else if (file.task_id) {
        problems.push({
          file: file.original_name,
          reason: 'This file was already used in a task.',
        });
      } else if (!acceptedMime.has(file.mime_type)) {
        problems.push({ file: file.original_name, reason: 'This tool cannot use this file type.' });
      }
    }
    if (problems.length > 0) {
      throw new HttpError(
        400,
        'FILES_NOT_USABLE',
        'Some files cannot be used for this task.',
        problems
      );
    }

    // Page ranges must fit the document (T03), checked now rather than after queueing.
    if (taskOptions.ranges && ordered[0].page_count) {
      const highest = highestRequestedPage(taskOptions.ranges);
      if (highest > ordered[0].page_count || highest < 1) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Some options are not valid.', [
          {
            field: 'options.ranges',
            message: `This PDF has ${ordered[0].page_count} pages. Use pages 1 to ${ordered[0].page_count}.`,
          },
        ]);
      }
    }

    // Changes placed on pages (edit, redact, organize) must name pages the document has.
    // Only editor settings name pages (OCR's "pages" option is a choice, not a list).
    const pageCount = ordered[0].page_count;
    const listOf = (key) =>
      toolConfig.options[key]?.type === 'structured' && Array.isArray(taskOptions[key])
        ? taskOptions[key]
        : [];
    if (pageCount) {
      const named = [
        ...listOf('edits').map((edit) => ['edits', edit.page]),
        ...listOf('regions').map((region) => ['regions', region.page]),
        ...listOf('pages').map((entry) => ['pages', entry.source]),
        ...(Array.isArray(secrets.signature?.placements) ? secrets.signature.placements : []).map(
          (placement) => ['signature', placement.page]
        ),
      ];
      const outside = named.find(([, page]) => page > pageCount);
      if (outside) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Some options are not valid.', [
          {
            field: `options.${outside[0]}`,
            message: `This PDF has ${pageCount} page${pageCount === 1 ? '' : 's'}; page ${outside[1]} does not exist.`,
          },
        ]);
      }
    }

    const totalBytes = ordered.reduce((sum, file) => sum + Number(file.size_bytes), 0);
    if (totalBytes > limits.maxTaskBytes) {
      const allowedMb = Math.round(limits.maxTaskBytes / (1024 * 1024));
      throw planLimit(
        400,
        `Files in one task can total up to ${allowedMb} MB on your plan.`,
        'maxTaskBytes',
        totalBytes,
        limits.maxTaskBytes
      );
    }

    await checkDailyAndConcurrentLimits(client, { owner, tier, ipHash });

    const inputFiles = ordered.map((file) => ({
      id: file.id,
      name: file.original_name,
      size_kb: Math.ceil(Number(file.size_bytes) / 1024),
      pages: file.page_count,
    }));
    const column = historyOwnerColumn(owner);
    const task = await client.query(
      `INSERT INTO history (${column}, tool, status, options, input_files)
       VALUES ($1, $2, 'queued', $3, $4) RETURNING *`,
      [owner.id, tool, JSON.stringify(taskOptions), JSON.stringify(inputFiles)]
    );
    await client.query('UPDATE files SET task_id = $1 WHERE id = ANY($2::uuid[])', [
      task.rows[0].id,
      fileIds,
    ]);
    const usage = await client.query(
      `INSERT INTO usage_events (${column}, tool, bytes_in) VALUES ($1, $2, $3) RETURNING id`,
      [owner.id, tool, totalBytes]
    );
    return { task: task.rows[0], usageEventId: usage.rows[0].id, secrets };
  });
}

/**
 * Undoes a task that could not be queued: the files become usable again and the attempt does
 * not count against the daily limit.
 */
async function abandonTask(db, { task, usageEventId }) {
  await withTransaction(db, async (client) => {
    await client.query('UPDATE files SET task_id = NULL WHERE task_id = $1', [task.id]);
    await client.query('DELETE FROM usage_events WHERE id = $1', [usageEventId]);
    await client.query('DELETE FROM history WHERE id = $1', [task.id]);
  });
}

async function markTaskFailed(db, taskId, code, message) {
  await db.query(
    `UPDATE history SET status = 'failed', error_code = $2, error_message = $3,
            finished_at = now(), expires_at = now() + ${TASK_RETENTION}
     WHERE id = $1 AND status IN ('queued', 'processing')`,
    [taskId, code, message]
  );
}

async function findOwnedTask(db, owner, taskId) {
  const { rows } = await db.query(
    `SELECT * FROM history WHERE id = $1 AND ${historyOwnerColumn(owner)} = $2`,
    [taskId, owner.id]
  );
  return rows[0] || null;
}

async function liveOutputs(db, taskId) {
  const { rows } = await db.query(
    `SELECT id, object_key, original_name, mime_type, size_bytes, page_count, expires_at
     FROM files
     WHERE task_id = $1 AND role = 'output' AND deleted_at IS NULL AND expires_at > now()
     ORDER BY created_at`,
    [taskId]
  );
  return rows;
}

const STAGES = { queued: 'queued', processing: 'processing' };

/** Plain-language notes for the result page, e.g. FR-T12-03 font substitution. */
function notesFor(task) {
  const notes = [];
  const substituted = task.fidelity?.fontsSubstituted ?? [];
  if (task.status === 'success' && substituted.length > 0) {
    const allCompatible = substituted.every((font) => font.metricCompatible);
    notes.push({
      code: 'FONTS_SUBSTITUTED',
      message: allCompatible
        ? 'Some fonts were substituted with ones that have the same size and spacing.'
        : 'Some fonts were not available and were replaced. Spacing may differ slightly.',
      fonts: substituted.map(({ requested, replacement }) => ({
        requested,
        replacement,
      })),
    });
  }
  // Reports from the tool itself: what was found, removed or approximated (T18–T29).
  if (task.status === 'success' && task.fidelity?.gate === 'best-effort') {
    // FR-T18-03: conversions out of PDF always say they are best effort.
    notes.push({
      code: 'BEST_EFFORT',
      message:
        'This is a best-effort conversion: PDFs don’t store paragraphs or tables, so complex layouts may need touching up.',
    });
  }
  if (task.status === 'success' && Array.isArray(task.fidelity?.notes)) {
    const code = task.fidelity.gate === 'best-effort' ? 'BEST_EFFORT' : 'TOOL_REPORT';
    for (const message of task.fidelity.notes.slice(0, 20)) {
      if (typeof message === 'string') notes.push({ code, message: message.slice(0, 500) });
    }
  }
  return notes;
}

/** The task as the client sees it (FR-CORE-19/25/28). */
function toPublicTask(task, outputs = []) {
  return {
    id: task.id,
    tool: task.tool,
    status: task.status,
    stage: STAGES[task.status] ?? 'finished',
    progress: task.progress,
    inputFiles: task.input_files.map(({ name, size_kb: sizeKb, pages }) => ({
      name,
      sizeKb,
      pages,
    })),
    outputs: outputs.map((file) => ({
      id: file.id,
      name: file.original_name,
      mimeType: file.mime_type,
      sizeBytes: Number(file.size_bytes),
      pageCount: file.page_count,
    })),
    options: task.options,
    notes: notesFor(task),
    error: task.error_code ? { code: task.error_code, message: task.error_message } : null,
    createdAt: task.created_at,
    startedAt: task.started_at,
    finishedAt: task.finished_at,
    expiresAt: task.expires_at,
  };
}

/**
 * FR-CORE-29 "Delete now": removes every stored file of the task immediately. A task that has
 * not started is cancelled; a running one must finish first.
 */
async function deleteTaskFiles({ db, storage, task }) {
  // FR-SHR-04: "Delete now" also revokes every share link of the task.
  await db.query(
    'UPDATE share_links SET revoked_at = now() WHERE task_id = $1 AND revoked_at IS NULL',
    [task.id]
  );
  const { rows } = await db.query(
    'SELECT id, object_key FROM files WHERE task_id = $1 AND deleted_at IS NULL',
    [task.id]
  );
  for (const file of rows) await storage.deleteObject(file.object_key);
  if (rows.length > 0) {
    await db.query('UPDATE files SET deleted_at = now() WHERE id = ANY($1::uuid[])', [
      rows.map((file) => file.id),
    ]);
  }
}

async function listHistory(db, userId, { page, limit, tool, status }) {
  const filters = ['user_id = $1'];
  const values = [userId];
  if (tool) {
    values.push(tool);
    filters.push(`tool = $${values.length}`);
  }
  if (status) {
    values.push(status);
    filters.push(`status = $${values.length}`);
  }
  const where = filters.join(' AND ');
  const total = (await db.query(`SELECT count(*)::int AS n FROM history WHERE ${where}`, values))
    .rows[0].n;
  values.push(limit, (page - 1) * limit);
  const { rows } = await db.query(
    `SELECT * FROM history WHERE ${where}
     ORDER BY created_at DESC LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values
  );
  // Result files still available for download (FR-HIS-01/03), one query for the whole page.
  const outputs = new Map(rows.map((row) => [row.id, []]));
  if (rows.length > 0) {
    const files = await db.query(
      `SELECT id, task_id, original_name, mime_type, size_bytes, page_count FROM files
       WHERE task_id = ANY($1::uuid[]) AND role = 'output' AND deleted_at IS NULL
         AND expires_at > now()
       ORDER BY created_at`,
      [rows.map((row) => row.id)]
    );
    for (const file of files.rows) outputs.get(file.task_id).push(file);
  }
  return { rows: rows.map((row) => ({ row, outputs: outputs.get(row.id) })), total };
}

module.exports = {
  normalizeOptions,
  createTask,
  abandonTask,
  markTaskFailed,
  findOwnedTask,
  liveOutputs,
  toPublicTask,
  deleteTaskFiles,
  listHistory,
  notFound,
  TASK_RETENTION,
};
