/**
 * server/src/controllers/authController.js
 * Register, login, logout, current user, delete account
 * (SRS FR-AUTH-01…08, 14; FR-GST-07; endpoint catalogue §6.2.1).
 */

const { HttpError } = require('../utils/httpError');
const { sendSuccess } = require('../utils/respond');
const { withTransaction } = require('../utils/transaction');
const { setAuthCookie, clearAuthCookie, clearGuestCookie } = require('../utils/cookies');
const { signAccessToken } = require('../services/tokenService');
const { claimGuestSession } = require('../services/guestService');
const {
  toPublicUser,
  createUser,
  verifyCredentials,
  userTasksLast24h,
  updateUser,
  deleteUser,
} = require('../services/userService');
const { limitsFor } = require('../config/plans');

function createAuthController({ db, config }) {
  /** Hands any guest work from this browser over to the account (FR-GST-07). */
  async function claimGuestWork(req, user, client) {
    if (req.guest) await claimGuestSession(client, req.guest.id, user.id);
  }

  /** Sets the cookies only after the database work has committed. */
  function startSession(req, res, user) {
    if (req.guest) clearGuestCookie(res, config);
    setAuthCookie(res, config, signAccessToken(user.id, config));
  }

  async function register(req, res) {
    const user = await withTransaction(db, async (client) => {
      const created = await createUser(client, req.body);
      await claimGuestWork(req, created, client);
      return created;
    });
    startSession(req, res, user);
    req.log?.info({ userId: user.id }, 'account created');
    sendSuccess(res, { user: toPublicUser(user) }, 201);
  }

  async function login(req, res) {
    const user = await verifyCredentials(db, req.body.email, req.body.password);
    if (!user) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }
    await withTransaction(db, (client) => claimGuestWork(req, user, client));
    startSession(req, res, user);
    sendSuccess(res, { user: toPublicUser(user) });
  }

  function logout(_req, res) {
    clearAuthCookie(res, config);
    res.status(204).end();
  }

  async function me(req, res) {
    const limits = limitsFor(req.user.plan);
    const used = await userTasksLast24h(db, req.user.id);
    sendSuccess(res, {
      user: toPublicUser(req.user),
      limits,
      usage: {
        tasksLast24h: used,
        tasksRemaining: Math.max(limits.tasksPer24h - used, 0),
      },
    });
  }

  async function updateAccount(req, res) {
    const user = await updateUser(db, req.user.id, req.body);
    if (!user) throw new HttpError(401, 'UNAUTHENTICATED', 'Please sign in again.');
    sendSuccess(res, { user: toPublicUser(user) });
  }

  async function deleteAccount(req, res) {
    if (req.body.confirmEmail !== req.user.email) {
      throw new HttpError(
        400,
        'CONFIRMATION_MISMATCH',
        'Type your account email exactly to confirm deletion.',
        [{ field: 'confirmEmail', message: 'This does not match your account email.' }]
      );
    }
    await deleteUser(db, req.user.id);
    clearAuthCookie(res, config);
    req.log?.info({ userId: req.user.id }, 'account deleted');
    res.status(204).end();
  }

  return { register, login, logout, me, updateAccount, deleteAccount };
}

module.exports = { createAuthController };
