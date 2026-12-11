/**
 * server/src/services/tokenService.js
 * Access tokens (SRS FR-AUTH-05, NFR-SEC-04): HS256 JWT, `sub` = user UUID, 7-day expiry.
 * Each token names its signing key (`kid`, derived from the secret) so JWT_SECRET can be
 * rotated: tokens signed with JWT_SECRET_PREVIOUS stay valid until they expire.
 */

const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const TOKEN_LIFETIME = '7d';

const keyIdOf = (secret) =>
  crypto.createHash('sha256').update(secret).digest('base64url').slice(0, 12);

function signAccessToken(userId, config) {
  // `iat` has whole seconds only; `iatMs` lets a password change end older sessions precisely.
  return jwt.sign({ iatMs: Date.now() }, config.jwtSecret, {
    algorithm: 'HS256',
    subject: userId,
    expiresIn: TOKEN_LIFETIME,
    keyid: keyIdOf(config.jwtSecret),
  });
}

/**
 * Reads a valid token: the user ID and when it was issued (ms since 1970), or null for
 * anything invalid or expired.
 */
function readAccessToken(token, config) {
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) return null;

  const decoded = jwt.decode(token, { complete: true });
  const kid = decoded?.header?.kid;
  const secrets = [config.jwtSecret, config.jwtSecretPrevious].filter(Boolean);
  const secret = secrets.find((candidate) => keyIdOf(candidate) === kid);
  if (!secret) return null;

  try {
    const payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
    if (typeof payload.sub !== 'string' || typeof payload.iat !== 'number') return null;
    const issuedAtMs = Number.isInteger(payload.iatMs) ? payload.iatMs : payload.iat * 1000;
    return { userId: payload.sub, issuedAtMs };
  } catch {
    return null;
  }
}

/** Returns the user ID from a valid token, or null for anything invalid or expired. */
function verifyAccessToken(token, config) {
  return readAccessToken(token, config)?.userId ?? null;
}

/**
 * ASVS V3.3: after a password change (or a Google takeover of an unverified account), tokens
 * issued before `validAfter` are no longer accepted. Both times come from the API's clock.
 */
function issuedBeforeCutoff(issuedAtMs, validAfter) {
  if (!validAfter) return false;
  return issuedAtMs < new Date(validAfter).getTime();
}

module.exports = {
  signAccessToken,
  readAccessToken,
  verifyAccessToken,
  issuedBeforeCutoff,
  TOKEN_LIFETIME,
};
