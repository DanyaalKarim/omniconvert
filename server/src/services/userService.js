/**
 * server/src/services/userService.js
 * Accounts (SRS FR-AUTH-01…03, 06, 08, 14). Password hashes never leave this module.
 */

const bcrypt = require('bcrypt');
const { HttpError } = require('../utils/httpError');

const BCRYPT_COST = 12; // FR-AUTH-03

// Compared against when the email is unknown, so a failed login takes the same time
// whether or not the account exists (FR-AUTH-06).
const DUMMY_HASH = bcrypt.hashSync('omniconvert-timing-equaliser', BCRYPT_COST);

const PUBLIC_COLUMNS = 'id, name, email, plan, theme_preference, created_at, updated_at';
// Read alongside the public columns, never sent: sign-in methods and the session cut-off.
const ACCOUNT_COLUMNS = `${PUBLIC_COLUMNS}, sessions_valid_after,
  (password_hash IS NOT NULL) AS has_password, (google_sub IS NOT NULL) AS has_google`;

/** The only shape in which a user leaves the server. */
function toPublicUser(row) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    plan: row.plan,
    themePreference: row.theme_preference,
    createdAt: row.created_at,
    // How this account signs in (Account settings shows the right password form).
    signInMethods: {
      password: row.has_password ?? true,
      google: row.has_google ?? false,
    },
  };
}

async function createUser(db, { email, password, name }) {
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  try {
    const { rows } = await db.query(
      `INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3)
       RETURNING ${PUBLIC_COLUMNS}`,
      [email, passwordHash, name ?? null]
    );
    return rows[0];
  } catch (err) {
    if (err.code === '23505') {
      throw new HttpError(409, 'EMAIL_TAKEN', 'An account with this email already exists.', [
        { field: 'email', message: 'An account with this email already exists.' },
      ]);
    }
    throw err;
  }
}

/** Returns the user when the email and password match; otherwise null. */
async function verifyCredentials(db, email, password) {
  const { rows } = await db.query(
    `SELECT ${ACCOUNT_COLUMNS}, password_hash FROM users WHERE email = $1`,
    [email]
  );
  const row = rows[0];
  const matches = await bcrypt.compare(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !matches) return null;
  const { password_hash: _hash, ...user } = row;
  return user;
}

async function findUserById(db, id) {
  const { rows } = await db.query(`SELECT ${ACCOUNT_COLUMNS} FROM users WHERE id = $1`, [id]);
  return rows[0] || null;
}

/**
 * FR-AUTH-13: changes (or, for a Google-only account, sets) the password and signs out every
 * other session. A wrong current password is refused without saying more.
 * @returns {Promise<object>} the updated account row
 */
async function changePassword(db, id, { currentPassword, newPassword }) {
  const { rows } = await db.query('SELECT password_hash FROM users WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(401, 'UNAUTHENTICATED', 'Please sign in again.');
  const existing = rows[0].password_hash;
  if (existing) {
    const matches =
      typeof currentPassword === 'string' && (await bcrypt.compare(currentPassword, existing));
    if (!matches) {
      throw new HttpError(
        400,
        'INVALID_CURRENT_PASSWORD',
        'Your current password is not correct.',
        [{ field: 'currentPassword', message: 'This is not your current password.' }]
      );
    }
  }
  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_COST);
  const { rows: updated } = await db.query(
    `UPDATE users SET password_hash = $2, sessions_valid_after = $3
     WHERE id = $1 RETURNING ${ACCOUNT_COLUMNS}`,
    [id, passwordHash, new Date()] // the API's clock, as tokens use (see tokenService)
  );
  return updated[0];
}

/**
 * FR-AUTH-12: the account for a verified Google identity — found by Google ID, else linked to
 * an account with the same email, else created. Linking takes over an account whose email was
 * never proven: its password is removed and its sessions end, so whoever registered that
 * address first cannot keep a way in (account pre-hijacking).
 * @returns {Promise<{ user: object, created: boolean, linked: boolean }>}
 */
async function findOrCreateGoogleUser(db, { sub, email, name }) {
  const bySub = await db.query(`SELECT ${ACCOUNT_COLUMNS} FROM users WHERE google_sub = $1`, [sub]);
  if (bySub.rows[0]) return { user: bySub.rows[0], created: false, linked: false };

  const linked = await db.query(
    `UPDATE users SET google_sub = $1, password_hash = NULL, sessions_valid_after = $3
     WHERE email = $2 AND google_sub IS NULL RETURNING ${ACCOUNT_COLUMNS}`,
    [sub, email, new Date()]
  );
  if (linked.rows[0]) return { user: linked.rows[0], created: false, linked: true };

  const created = await db.query(
    `INSERT INTO users (email, google_sub, name) VALUES ($1, $2, $3) RETURNING ${ACCOUNT_COLUMNS}`,
    [email, sub, name ? name.slice(0, 80) : null]
  );
  return { user: created.rows[0], created: true, linked: false };
}

async function userTasksLast24h(db, userId) {
  const { rows } = await db.query(
    `SELECT count(*)::int AS n FROM usage_events
     WHERE user_id = $1 AND created_at > now() - interval '24 hours'`,
    [userId]
  );
  return rows[0].n;
}

/** FR-AUTH-14: history, files, usage and claimed guest links go with the account (FK cascade). */
/** Updates the display name and/or appearance preference; returns the public row. */
async function updateUser(db, id, { name, themePreference }) {
  const sets = [];
  const values = [id];
  if (name !== undefined) {
    values.push(name);
    sets.push(`name = $${values.length}`);
  }
  if (themePreference !== undefined) {
    values.push(themePreference);
    sets.push(`theme_preference = $${values.length}`);
  }
  const { rows } = await db.query(
    `UPDATE users SET ${sets.join(', ')} WHERE id = $1 RETURNING ${ACCOUNT_COLUMNS}`,
    values
  );
  return rows[0] || null;
}

async function deleteUser(db, id) {
  const { rowCount } = await db.query('DELETE FROM users WHERE id = $1', [id]);
  return rowCount === 1;
}

module.exports = {
  toPublicUser,
  createUser,
  verifyCredentials,
  findUserById,
  changePassword,
  findOrCreateGoogleUser,
  userTasksLast24h,
  updateUser,
  deleteUser,
};
