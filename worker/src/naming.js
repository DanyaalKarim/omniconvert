/**
 * worker/src/naming.js
 * Download names for outputs (SRS FR-CORE-25): `omniconvert-<what>-yyyyMMdd-HHmm.pdf`, or the
 * input's own name when one file becomes one file.
 */

const path = require('path');

const pad = (n) => String(n).padStart(2, '0');

function stamp(date) {
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}`
  );
}

/** "Holiday photo.jpeg" → "Holiday photo.pdf" */
function withExtension(fileName, extension) {
  const base = path.parse(fileName).name.trim() || 'document';
  return `${base}${extension}`;
}

module.exports = { stamp, withExtension };
