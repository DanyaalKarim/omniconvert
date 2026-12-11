/**
 * server/src/utils/download.js
 * Streams a stored output to the browser as an attachment (FR-STO-05/06, FR-SHR-03).
 */

/** RFC 6266 download name: a plain ASCII fallback plus the exact UTF-8 name. */
function contentDisposition(name) {
  const fallback = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/** @param {{ object_key: string, mime_type: string, size_bytes: number|string, original_name: string }} file */
async function streamFile(res, storage, file) {
  const body = await storage.getObjectStream(file.object_key);
  res.setHeader('Content-Type', file.mime_type);
  res.setHeader('Content-Length', String(file.size_bytes));
  res.setHeader('Content-Disposition', contentDisposition(file.original_name));
  res.setHeader('Cache-Control', 'private, no-store');
  for await (const chunk of body) {
    if (!res.write(chunk)) await new Promise((resolve) => res.once('drain', resolve));
  }
  res.end();
}

module.exports = { contentDisposition, streamFile };
