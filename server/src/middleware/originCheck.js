/**
 * server/src/middleware/originCheck.js
 * CSRF defence for cookie-authenticated browsers (SRS NFR-SEC-03): cookies are SameSite=Lax,
 * and any state-changing request that carries an Origin header must come from CLIENT_URL.
 * Requests without Origin (curl, server-to-server, Bearer clients) are not browser CSRF.
 */

const { HttpError } = require('../utils/httpError');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function createOriginCheck(config) {
  const allowed = new URL(config.clientUrl).origin;
  return function originCheck(req, _res, next) {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = req.get('origin');
    if (origin && origin !== allowed) {
      return next(new HttpError(403, 'ORIGIN_NOT_ALLOWED', 'This request origin is not allowed.'));
    }
    return next();
  };
}

module.exports = { createOriginCheck };
