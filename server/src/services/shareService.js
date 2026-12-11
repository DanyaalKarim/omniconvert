/**
 * server/src/services/shareService.js
 * Share links (SRS FR-SHR-01…04): a 128-bit random token, shown once to its owner; only its
 * SHA-256 is stored. A link works while the task's files exist and until it is revoked, and
 * never reveals who shared it.
 */

const crypto = require('crypto');
const { HttpError } = require('../utils/httpError');

const TOKEN_BYTES = 16; // 128 bits (FR-SHR-02)
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/; // 16 bytes in base64url

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const goneError = () =>
  new HttpError(
    404,
    'SHARE_NOT_FOUND',
    'This link has expired or was removed. Ask the sender to share the file again.'
  );

/**
 * Creates a link for a successful task the user owns. Earlier links of the same task are
 * revoked, so there is at most one working link per task.
 * @returns {Promise<{ token: string, expiresAt: Date }>}
 */
async function createShareLink(db, { task, userId }) {
  if (task.status !== 'success') {
    throw new HttpError(409, 'TASK_NOT_READY', 'Only a finished result can be shared.');
  }
  const { rows: outputs } = await db.query(
    `SELECT min(expires_at) AS expires_at, count(*)::int AS n FROM files
     WHERE task_id = $1 AND role = 'output' AND deleted_at IS NULL AND expires_at > now()`,
    [task.id]
  );
  const filesExpireAt = outputs[0].n > 0 ? outputs[0].expires_at : null;
  if (!filesExpireAt) {
    throw new HttpError(410, 'TASK_EXPIRED', 'These files were deleted, so they can’t be shared.');
  }
  // FR-SHR-02: never later than the files themselves.
  const expiresAt =
    task.expires_at && new Date(task.expires_at) < new Date(filesExpireAt)
      ? task.expires_at
      : filesExpireAt;

  const token = crypto.randomBytes(TOKEN_BYTES).toString('base64url');
  await db.query(
    'UPDATE share_links SET revoked_at = now() WHERE task_id = $1 AND revoked_at IS NULL',
    [task.id]
  );
  await db.query(
    `INSERT INTO share_links (token_hash, task_id, created_by, expires_at) VALUES ($1, $2, $3, $4)`,
    [hashToken(token), task.id, userId, expiresAt]
  );
  return { token, expiresAt: new Date(expiresAt) };
}

/** The working link for a token, with the file it shares; throws 404 for anything else. */
async function findShare(db, token) {
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) throw goneError();
  const { rows } = await db.query(
    `SELECT s.id, s.task_id, s.created_by, s.expires_at AS link_expires_at,
            f.id AS file_id, f.object_key, f.original_name, f.mime_type, f.size_bytes,
            f.page_count, f.expires_at AS file_expires_at
     FROM share_links s
     JOIN history h ON h.id = s.task_id AND h.status = 'success'
     JOIN files f ON f.task_id = s.task_id AND f.role = 'output'
                 AND f.deleted_at IS NULL AND f.expires_at > now()
     WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
     ORDER BY f.created_at
     LIMIT 1`,
    [hashToken(token)]
  );
  if (!rows[0]) throw goneError();
  return rows[0];
}

/** What anyone with the link may see (FR-SHR-03): no owner, no task ID, no storage key. */
function toPublicShare(share) {
  const fileExpires = new Date(share.file_expires_at);
  const linkExpires = new Date(share.link_expires_at);
  return {
    file: {
      name: share.original_name,
      mimeType: share.mime_type,
      sizeBytes: Number(share.size_bytes),
      pageCount: share.page_count,
    },
    expiresAt: (fileExpires < linkExpires ? fileExpires : linkExpires).toISOString(),
  };
}

async function countDownload(db, shareId) {
  await db.query('UPDATE share_links SET download_count = download_count + 1 WHERE id = $1', [
    shareId,
  ]);
}

/** FR-SHR-04: only the user who created the link can revoke it. */
async function revokeShare(db, { token, userId }) {
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) throw goneError();
  const { rowCount } = await db.query(
    `UPDATE share_links SET revoked_at = now()
     WHERE token_hash = $1 AND created_by = $2 AND revoked_at IS NULL`,
    [hashToken(token), userId]
  );
  if (rowCount === 0) throw goneError();
}

/** Revokes every link of a task (used when the owner stops sharing from the result page). */
async function revokeTaskShares(db, taskId) {
  const { rowCount } = await db.query(
    'UPDATE share_links SET revoked_at = now() WHERE task_id = $1 AND revoked_at IS NULL',
    [taskId]
  );
  return rowCount;
}

module.exports = {
  createShareLink,
  findShare,
  toPublicShare,
  countDownload,
  revokeShare,
  revokeTaskShares,
  hashToken,
  TOKEN_PATTERN,
};
