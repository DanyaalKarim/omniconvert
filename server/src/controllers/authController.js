/**
 * server/src/controllers/authController.js
 * Register, login, logout, current user, account settings, Google sign-in, delete account
 * (SRS FR-AUTH-01…08, 12–14; FR-GST-07; endpoint catalogue §6.2.1).
 */

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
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
  changePassword: changeUserPassword,
  findOrCreateGoogleUser,
  deleteUser,
} = require('../services/userService');
const { createGoogleClient } = require('../services/googleService');

const FLOW_COOKIE = 'oc_google_flow';
const FLOW_PATH = '/api/v1/auth/google';
const FLOW_MINUTES = 10;

/** Only a path on our own site, never another host ("//evil", "/\\evil", "https://…"). */
function safeRedirect(value) {
  if (typeof value !== 'string' || value.length > 512) return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  // No control characters (header splitting) and no backslashes (browsers read them as "/").
  for (const char of value) if (char.charCodeAt(0) < 0x20 || char === '\\') return '/';
  return value;
}

const sameText = (a, b) =>
  typeof a === 'string' &&
  typeof b === 'string' &&
  a.length === b.length &&
  crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const { limitsFor } = require('../config/plans');

function createAuthController({ db, config, storage, googleClient }) {
  const clientBase = config.clientUrl.replace(/\/+$/, '');
  const google =
    googleClient ??
    (config.google
      ? createGoogleClient(config.google, {
          redirectUri: `${config.apiPublicUrl}${FLOW_PATH}/callback`,
        })
      : null);
  const flowCookieOptions = {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'lax', // sent on Google's top-level redirect back to us
    path: FLOW_PATH,
  };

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

  /** ASVS session termination: every session of this account ends, on every device. */
  async function logoutEverywhere(req, res) {
    await db.query('UPDATE users SET sessions_valid_after = $2 WHERE id = $1', [
      req.user.id,
      new Date(),
    ]);
    clearAuthCookie(res, config);
    req.log?.info({ userId: req.user.id }, 'signed out everywhere');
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
    // FR-AUTH-14: the files go now, not at the next sweep. Rows cascade with the account.
    if (storage) {
      const { rows } = await db.query(
        'SELECT object_key FROM files WHERE owner_user_id = $1 AND deleted_at IS NULL',
        [req.user.id]
      );
      for (const { object_key: key } of rows) {
        await storage.deleteObject(key).catch((err) => {
          // The hourly orphan sweep removes anything left behind (FR-STO-03).
          req.log?.warn({ err: err.message }, 'file not deleted with account; sweep will retry');
        });
      }
    }
    await deleteUser(db, req.user.id);
    clearAuthCookie(res, config);
    req.log?.info({ userId: req.user.id }, 'account deleted');
    res.status(204).end();
  }

  /** Which sign-in buttons the website should show. */
  function providers(_req, res) {
    res.setHeader('Cache-Control', 'public, max-age=300');
    sendSuccess(res, { providers: { password: true, google: Boolean(google) } });
  }

  /** FR-AUTH-12: sends the browser to Google, remembering the attempt in a short-lived cookie. */
  function googleStart(req, res) {
    if (!google) return res.redirect(303, `${clientBase}/login?error=google_unavailable`);
    const attempt = google.begin();
    const flow = jwt.sign(
      {
        state: attempt.state,
        nonce: attempt.nonce,
        verifier: attempt.verifier,
        redirect: safeRedirect(req.query.redirect),
      },
      config.jwtSecret,
      { algorithm: 'HS256', audience: 'google-flow', expiresIn: `${FLOW_MINUTES}m` }
    );
    res.cookie(FLOW_COOKIE, flow, { ...flowCookieOptions, maxAge: FLOW_MINUTES * 60_000 });
    res.setHeader('Cache-Control', 'no-store');
    return res.redirect(303, attempt.url);
  }

  /** Google sends the browser back here; any failure returns to the sign-in page. */
  async function googleCallback(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.clearCookie(FLOW_COOKIE, flowCookieOptions);
    const fail = (reason) => {
      req.log?.warn({ reason }, 'google sign-in failed');
      return res.redirect(303, `${clientBase}/login?error=google`);
    };
    if (!google) return fail('not configured');

    let flow;
    try {
      flow = jwt.verify(req.cookies?.[FLOW_COOKIE] ?? '', config.jwtSecret, {
        algorithms: ['HS256'],
        audience: 'google-flow',
      });
    } catch {
      return fail('missing or expired attempt');
    }
    if (req.query.error) return fail('cancelled at Google');
    if (!sameText(req.query.state, flow.state)) return fail('state mismatch');
    if (typeof req.query.code !== 'string' || req.query.code.length > 2048) {
      return fail('no code');
    }

    let identity;
    try {
      identity = await google.finish({
        code: req.query.code,
        verifier: flow.verifier,
        nonce: flow.nonce,
      });
    } catch (err) {
      return fail(err.reason ?? 'exchange failed');
    }

    const { user, created, linked } = await withTransaction(db, async (client) => {
      const result = await findOrCreateGoogleUser(client, identity);
      await claimGuestWork(req, result.user, client);
      return result;
    });
    startSession(req, res, user);
    req.log?.info({ userId: user.id, created, linked }, 'signed in with google');
    return res.redirect(303, `${clientBase}${safeRedirect(flow.redirect)}`);
  }

  /** FR-AUTH-13: change (or first set) the password; other sessions end, this one continues. */
  async function changePassword(req, res) {
    const user = await changeUserPassword(db, req.user.id, req.body);
    setAuthCookie(res, config, signAccessToken(user.id, config));
    req.log?.info({ userId: user.id }, 'password changed');
    sendSuccess(res, { user: toPublicUser(user) });
  }

  return {
    register,
    login,
    logout,
    logoutEverywhere,
    me,
    updateAccount,
    deleteAccount,
    providers,
    googleStart,
    googleCallback,
    changePassword,
  };
}

module.exports = { createAuthController };
