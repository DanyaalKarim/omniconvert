/**
 * server/src/utils/secretBox.js
 * Seals short secrets (e.g. the password for Protect / Unlock PDF) for the trip from the API to
 * the worker through Redis (SRS NFR-SEC-09). AES-256-GCM with a key derived from
 * TASK_SECRET_KEY, which only the API and the worker know; tampering makes opening fail.
 * Sealed values are never written to PostgreSQL or the logs.
 */

const crypto = require('crypto');

const VERSION = 'v1';

const keyFrom = (keyMaterial) =>
  Buffer.from(crypto.hkdfSync('sha256', keyMaterial, 'omniconvert', 'task-secrets', 32));

/** @returns {string} "v1.<base64url of iv | tag | ciphertext>" */
function seal(value, keyMaterial) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyFrom(keyMaterial), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return `${VERSION}.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')}`;
}

/** Throws if the value was changed or sealed with another key. */
function open(sealed, keyMaterial) {
  const [version, payload] = String(sealed).split('.');
  if (version !== VERSION || !payload) throw new Error('Unsupported sealed value');
  const raw = Buffer.from(payload, 'base64url');
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    keyFrom(keyMaterial),
    raw.subarray(0, 12)
  );
  decipher.setAuthTag(raw.subarray(12, 28));
  const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString(
    'utf8'
  );
  return JSON.parse(text);
}

module.exports = { seal, open };
