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

/** The only shape in which a user leaves the server. */
function toPublicUser(row) {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    plan: row.plan,
    themePreference: row.theme_preference,
    createdAt: row.created_at,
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
    `SELECT ${PUBLIC_COLUMNS}, password_hash FROM users WHERE email = $1`,
    [email]
  );
  const row = rows[0];
  const matches = await bcrypt.compare(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !matches) return null;
  const { password_hash: _hash, ...user } = row;
  return user;
}

async function findUserById(db, id) {
  const { rows } = await db.query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`, [id]);
  return rows[0] || null;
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
    `UPDATE users SET ${sets.join(', ')} WHERE id = $1 RETURNING ${PUBLIC_COLUMNS}`,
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
  userTasksLast24h,
  updateUser,
  deleteUser,
};
