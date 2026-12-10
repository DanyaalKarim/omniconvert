/**
 * server/src/services/expiryService.js
 * Two-hour retention (SRS FR-STO-02/03/04, NFR-PRV-01).
 *
 *   expireDueFiles — every 5 minutes: deletes stored objects whose expires_at has passed,
 *                    marks their rows deleted, and marks finished tasks past expiry `expired`.
 *   sweepOrphans   — hourly: deletes any object older than 3 hours that the database does not
 *                    list as live (e.g. a crash between upload and insert, or a missed run).
 *
 *   purgeOldRecords — hourly: history beyond the plan's retention (Free 30 days, Premium
 *                    365, unclaimed guests 7), usage events older than 7 days, and guest
 *                    sessions expired more than 7 days ago (SRS FR-HIS-08, §7.3).
 *   failStuckTasks  — every 5 minutes: tasks queued or processing for over 30 minutes are
 *                    failed with WORKER_INTERRUPTED (NFR-REL-02 safety net).
 *
 * The bucket's own lifecycle rule (1 day) is the last-resort safety net (set in the console).
 * Since Phase 4 these run on the worker as BullMQ repeatable jobs.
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

async function purgeOldRecords({ db }) {
  const history = await db.query(
    `DELETE FROM history h
     USING users u
     WHERE h.user_id = u.id
       AND h.status NOT IN ('queued', 'processing')
       AND h.created_at < now() - CASE WHEN u.plan = 'premium'
                                       THEN interval '365 days' ELSE interval '30 days' END`
  );
  const guests = await db.query(
    "DELETE FROM guest_sessions WHERE expires_at < now() - interval '7 days'"
  );
  const usage = await db.query(
    "DELETE FROM usage_events WHERE created_at < now() - interval '7 days'"
  );
  return {
    historyPurged: history.rowCount,
    guestSessionsPurged: guests.rowCount,
    usageEventsPurged: usage.rowCount,
  };
}

async function failStuckTasks({ db }) {
  const { rowCount } = await db.query(
    `UPDATE history SET status = 'failed', error_code = 'WORKER_INTERRUPTED',
            error_message = 'Processing was interrupted. Please try again.',
            finished_at = now(), expires_at = now() + interval '2 hours'
     WHERE status IN ('queued', 'processing') AND created_at < now() - interval '30 minutes'`
  );
  return { tasksFailed: rowCount };
}

module.exports = { expireDueFiles, sweepOrphans, purgeOldRecords, failStuckTasks, SWEEP_AGE_MS };
