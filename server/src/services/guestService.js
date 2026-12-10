/**
 * server/src/services/guestService.js
 * Guest sessions (SRS FR-GST-01…08, §7.2 guest_sessions).
 *
 * The guest cookie holds `<session id>.<HMAC>`, signed with GUEST_SESSION_SECRET, so a
 * visitor cannot forge or guess another guest's session. Only a keyed hash of the client
 * IP is stored, used to enforce limits per IP as well as per session (FR-GST-03).
 */

const crypto = require('crypto');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const hmac = (secret, label, value) =>
  crypto.createHmac('sha256', secret).update(`${label}:${value}`).digest('base64url');

function signGuestId(id, secret) {
  return `${id}.${hmac(secret, 'guest', id)}`;
}

/** Returns the session ID from a correctly signed cookie value, otherwise null. */
function verifyGuestCookie(value, secret) {
  if (typeof value !== 'string' || value.length > 200) return null;
  const [id, signature, extra] = value.split('.');
  if (extra !== undefined || !UUID.test(id ?? '') || !signature) return null;

  const expected = Buffer.from(hmac(secret, 'guest', id));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
  return id.toLowerCase();
}

function hashIp(ip, secret) {
  return hmac(secret, 'ip', ip || 'unknown');
}

async function createGuestSession(db, ipHash) {
  const { rows } = await db.query(
    'INSERT INTO guest_sessions (ip_hash) VALUES ($1) RETURNING id, ip_hash, expires_at',
    [ipHash]
  );
  return rows[0];
}

/** An unexpired session that has not been claimed by an account. */
async function findActiveGuestSession(db, id) {
  const { rows } = await db.query(
    `SELECT id, ip_hash, expires_at FROM guest_sessions
     WHERE id = $1 AND expires_at > now() AND claimed_by_user_id IS NULL`,
    [id]
  );
  return rows[0] || null;
}

/**
 * FR-GST-07: when a guest registers or logs in, unexpired tasks and files from the guest
 * session move to the account. Usage events move too, so signing up does not reset the
 * daily task count. Must run inside the caller's transaction.
 */
async function claimGuestSession(client, guestId, userId) {
  const claimed = await client.query(
    `UPDATE guest_sessions SET claimed_by_user_id = $2
     WHERE id = $1 AND claimed_by_user_id IS NULL RETURNING id`,
    [guestId, userId]
  );
  if (claimed.rowCount === 0) return { tasks: 0 };

  const tasks = await client.query(
    `UPDATE history SET user_id = $2, guest_session_id = NULL
     WHERE guest_session_id = $1 AND (expires_at IS NULL OR expires_at > now())`,
    [guestId, userId]
  );
  await client.query(
    `UPDATE files SET owner_user_id = $2, owner_guest_session_id = NULL
     WHERE owner_guest_session_id = $1 AND deleted_at IS NULL AND expires_at > now()`,
    [guestId, userId]
  );
  await client.query(
    `UPDATE usage_events SET user_id = $2, guest_session_id = NULL
     WHERE guest_session_id = $1`,
    [guestId, userId]
  );
  return { tasks: tasks.rowCount };
}

/** How close in time two guest sessions must start to be treated as one browser's twins. */
const TWIN_SESSION_WINDOW_SECONDS = 30;

/**
 * Closes the first-upload race (Phase 9). A browser without a guest cookie that sends two
 * uploads at once gets two sessions, but keeps only the last cookie, so the other file seems
 * to belong to someone else. When that browser starts a task, input files from a "twin"
 * session move to the current one. A twin must:
 *   - come from the same IP hash, and start within 30 seconds of the current session
 *     (simultaneous requests start milliseconds apart; the session is made before the body);
 *   - be unexpired, unclaimed and never used for a task (so it is an abandoned first request).
 * The caller must also already hold the file IDs: random UUIDs that only the uploading
 * browser was ever sent, so this cannot be used to take another visitor's files.
 * Must run inside the caller's transaction. Returns how many files moved.
 */
async function adoptTwinSessionFiles(client, guestId, fileIds) {
  const { rowCount } = await client.query(
    `UPDATE files f SET owner_guest_session_id = me.id
     FROM guest_sessions twin, guest_sessions me
     WHERE f.id = ANY($1::uuid[])
       AND me.id = $2
       AND f.owner_guest_session_id = twin.id
       AND twin.id <> me.id
       AND twin.ip_hash = me.ip_hash
       AND twin.claimed_by_user_id IS NULL
       AND twin.expires_at > now()
       AND abs(extract(epoch FROM twin.created_at - me.created_at)) <= $3
       AND f.role = 'input' AND f.task_id IS NULL AND f.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM history h WHERE h.guest_session_id = twin.id)`,
    [fileIds, guestId, TWIN_SESSION_WINDOW_SECONDS]
  );
  return rowCount;
}

/**
 * Tasks started in the last 24 hours, counted for this session and for every guest session
 * from the current IP hash (pass the hash of the requesting IP); the higher count applies (FR-GST-03, "whichever is reached first").
 */
async function guestTasksLast24h(db, guestId, ipHash) {
  const { rows } = await db.query(
    `SELECT
       (SELECT count(*) FROM usage_events
         WHERE guest_session_id = $1 AND created_at > now() - interval '24 hours')::int
         AS session_count,
       (SELECT count(*) FROM usage_events u JOIN guest_sessions g ON g.id = u.guest_session_id
         WHERE g.ip_hash = $2 AND u.created_at > now() - interval '24 hours')::int
         AS ip_count`,
    [guestId, ipHash]
  );
  return Math.max(rows[0].session_count, rows[0].ip_count);
}

module.exports = {
  signGuestId,
  verifyGuestCookie,
  hashIp,
  createGuestSession,
  findActiveGuestSession,
  claimGuestSession,
  adoptTwinSessionFiles,
  guestTasksLast24h,
  TWIN_SESSION_WINDOW_SECONDS,
};
