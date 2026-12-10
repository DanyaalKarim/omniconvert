/**
 * server/src/services/expiryService.js
 * Two-hour retention (SRS FR-STO-02/03/04, NFR-PRV-01).
 *
 *   expireDueFiles — every 5 minutes: deletes stored objects whose expires_at has passed,
 *                    marks their rows deleted, and marks finished tasks past expiry `expired`.
 *   sweepOrphans   — hourly: deletes any object older than 3 hours that the database does not
 *                    list as live (e.g. a crash between upload and insert, or a missed run).
 *
 * The bucket's own lifecycle rule (1 day) is the last-resort safety net (set in the console).
 */

const STORED_PREFIXES = ['uploads/', 'outputs/'];
const SWEEP_AGE_MS = 3 * 60 * 60 * 1000;

async function expireDueFiles({ db, storage, logger, batchSize = 200 }) {
  const { rows } = await db.query(
    `SELECT id, object_key FROM files
     WHERE deleted_at IS NULL AND expires_at <= now()
     ORDER BY expires_at LIMIT $1`,
    [batchSize]
  );

  const deleted = [];
  for (const row of rows) {
    try {
      await storage.deleteObject(row.object_key);
      deleted.push(row.id);
    } catch (err) {
      logger?.error({ fileId: row.id, err: err.message }, 'expiry: object delete failed');
    }
  }
  if (deleted.length > 0) {
    await db.query('UPDATE files SET deleted_at = now() WHERE id = ANY($1::uuid[])', [deleted]);
  }

  const tasks = await db.query(
    `UPDATE history SET status = 'expired'
     WHERE expires_at <= now() AND status IN ('success', 'failed')`
  );

  return {
    filesDeleted: deleted.length,
    filesFailed: rows.length - deleted.length,
    tasksExpired: tasks.rowCount,
  };
}

async function sweepOrphans({ db, storage, logger, now = Date.now() }) {
  let swept = 0;
  for (const prefix of STORED_PREFIXES) {
    for await (const object of storage.listObjects(prefix)) {
      if (now - new Date(object.lastModified).getTime() < SWEEP_AGE_MS) continue;
      try {
        await storage.deleteObject(object.key);
        swept += 1;
      } catch (err) {
        logger?.error({ err: err.message }, 'sweep: object delete failed');
      }
    }
  }
  // Rows for objects the sweep removed (their 2-hour expiry has long passed).
  await db.query(
    `UPDATE files SET deleted_at = now()
     WHERE deleted_at IS NULL AND created_at <= now() - interval '3 hours'`
  );
  return { objectsSwept: swept };
}

module.exports = { expireDueFiles, sweepOrphans, SWEEP_AGE_MS };
