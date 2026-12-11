/**
 * server/src/middleware/authMiddleware.js
 * Who is calling (EIR-API-4): a signed-in user (auth cookie or `Authorization: Bearer`),
 * a guest (guest-session cookie), or nobody yet.
 *
 *   identify            — runs on every request; sets req.user / req.guest, never rejects
 *   requireUser         — 401 unless signed in
 *   ensureGuestSession  — for tool endpoints (Phase 3+): issues a guest session on first use
 */

const { HttpError } = require('../utils/httpError');
const { AUTH_COOKIE, GUEST_COOKIE, setGuestCookie, clearAuthCookie } = require('../utils/cookies');
const { readAccessToken, issuedBeforeCutoff } = require('../services/tokenService');
const { findUserById } = require('../services/userService');
const {
  verifyGuestCookie,
  findActiveGuestSession,
  createGuestSession,
  signGuestId,
  hashIp,
} = require('../services/guestService');

function bearerToken(req) {
  const header = req.get('authorization');
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}

function createIdentify({ db, config }) {
  return async function identify(req, res, next) {
    try {
      req.user = null;
      req.guest = null;

      const fromCookie = req.cookies?.[AUTH_COOKIE];
      const token = readAccessToken(bearerToken(req) ?? fromCookie, config);
      if (token) {
        const user = await findUserById(db, token.userId);
        // Signed out everywhere after a password change (ASVS V3.3.3).
        if (user && !issuedBeforeCutoff(token.issuedAtMs, user.sessions_valid_after))
          req.user = user;
      }
      // A cookie for an account that no longer exists is cleared.
      if (fromCookie && !req.user) clearAuthCookie(res, config);

      const guestId = verifyGuestCookie(req.cookies?.[GUEST_COOKIE], config.guestSessionSecret);
      if (guestId) req.guest = await findActiveGuestSession(db, guestId);

      next();
    } catch (err) {
      next(err);
    }
  };
}

function requireUser(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'AUTH_REQUIRED', 'Please sign in to continue.'));
  return next();
}

function createEnsureGuestSession({ db, config }) {
  return async function ensureGuestSession(req, res, next) {
    try {
      if (req.user || req.guest) return next();
      req.guest = await createGuestSession(db, hashIp(req.ip, config.guestSessionSecret));
      setGuestCookie(res, config, signGuestId(req.guest.id, config.guestSessionSecret));
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

module.exports = { createIdentify, requireUser, createEnsureGuestSession };
