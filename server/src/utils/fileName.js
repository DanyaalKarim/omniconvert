/**
 * server/src/utils/fileName.js
 * Display names for uploaded files (SRS §7.2 files.original_name: sanitised, ≤ 255).
 * The name is shown back to its owner only; storage keys never contain it (FR-STO-10).
 */

const path = require('path');

const MAX_LENGTH = 255;

function sanitizeFileName(raw, fallback = 'file') {
  let name = String(raw ?? '').normalize('NFC');
  name = name.split(/[\\/]/).pop(); // drop any path a browser or client sent
  // eslint-disable-next-line no-control-regex -- stripping control characters is the point
  name = name.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').trim();
  name = name.replace(/^\.+/, ''); // no hidden-file or ".." names
  if (!name) name = fallback;

  if (name.length > MAX_LENGTH) {
    const ext = path.extname(name).slice(0, 16);
    name = name.slice(0, MAX_LENGTH - ext.length) + ext;
  }
  return name;
}

module.exports = { sanitizeFileName };
