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
  return jwt.sign({}, config.jwtSecret, {
    algorithm: 'HS256',
    subject: userId,
    expiresIn: TOKEN_LIFETIME,
    keyid: keyIdOf(config.jwtSecret),
  });
}

/** Returns the user ID from a valid token, or null for anything invalid or expired. */
function verifyAccessToken(token, config) {
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) return null;

  const decoded = jwt.decode(token, { complete: true });
  const kid = decoded?.header?.kid;
  const secrets = [config.jwtSecret, config.jwtSecretPrevious].filter(Boolean);
  const secret = secrets.find((candidate) => keyIdOf(candidate) === kid);
  if (!secret) return null;

  try {
    const payload = jwt.verify(token, secret, { algorithms: ['HS256'] });
    return typeof payload.sub === 'string' ? payload.sub : null;
  } catch {
    return null;
  }
}

module.exports = { signAccessToken, verifyAccessToken, TOKEN_LIFETIME };
