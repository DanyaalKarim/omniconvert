/**
 * server/src/services/fileService.js
 * Uploaded files: validate, store privately, record (SRS FR-CORE-05, FR-STO-01/02/10,
 * NFR-SEC-07, NFR-SEC-13). Every query is scoped to the owner, so another user's or guest's
 * file ID simply does not exist for the caller.
 */

const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const { PDFDocument } = require('pdf-lib');
const { HttpError } = require('../utils/httpError');
const { detectFileType } = require('../utils/fileType');
const { FILE_TYPES, UPLOAD_TOOLS } = require('../config/tools');

const PAGE_COUNT_MAX_BYTES = 100 * 1024 * 1024; // larger PDFs are counted by the worker later

/** The owner columns for the caller: a signed-in user or a guest session. */
function ownerOf(req) {
  if (req.user) return { column: 'owner_user_id', id: req.user.id };
  if (req.guest) return { column: 'owner_guest_session_id', id: req.guest.id };
  throw new HttpError(401, 'AUTH_REQUIRED', 'Please sign in to continue.');
}

function sha256OfFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(filePath)
      .on('error', reject)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')));
  });
}

const rejectFile = (status, code, message, fileName) =>
  new HttpError(status, code, message, [{ file: fileName, reason: message }]);

/** Page count and encryption for PDFs; 1 page for images; null where unknown until conversion. */
async function inspect(type, filePath, sizeBytes, fileName, tool) {
  if (['jpg', 'png', 'webp'].includes(type)) return { pageCount: 1 };
  if (type !== 'pdf' || sizeBytes > PAGE_COUNT_MAX_BYTES) return { pageCount: null };

  let pdf = null;
  try {
    pdf = await PDFDocument.load(await fsp.readFile(filePath), {
      ignoreEncryption: true,
      updateMetadata: false,
      throwOnInvalidObject: false,
    });
    return { pageCount: pdf.getPageCount(), encrypted: pdf.isEncrypted };
  } catch {
    // Most locked PDFs also lock their page list: not damage, just unknown until unlocked.
    if (pdf?.isEncrypted) return { pageCount: null, encrypted: true };
    // Repair PDF exists for exactly these files: accept them and let qpdf try.
    if (tool === 'repair-pdf') return { pageCount: null };
    throw rejectFile(400, 'FILE_DAMAGED', 'This PDF appears to be damaged.', fileName);
  }
}

function toPublicFile(row, extra = {}) {
  return {
    id: row.id,
    name: row.original_name,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    pageCount: row.page_count,
    expiresAt: row.expires_at,
    ...extra,
  };
}

/**
 * Validates an uploaded temporary file for `tool`, stores it under a random key and records it.
 * The caller always deletes the temporary file afterwards.
 */
async function storeUpload({ db, storage, owner, tool, tempFile }) {
  const { path: filePath, size: sizeBytes, originalname: fileName } = tempFile;
  const accepted = UPLOAD_TOOLS[tool].accepts;

  if (sizeBytes === 0) {
    throw rejectFile(400, 'FILE_EMPTY', 'This file is empty.', fileName);
  }
  const type = await detectFileType(filePath);
  if (!type || !accepted.includes(type)) {
    const labels = accepted.map((key) => FILE_TYPES[key].label).join(', ');
    throw rejectFile(
      400,
      'UNSUPPORTED_FILE_TYPE',
      `This tool accepts ${labels} files only. This file is not one of them.`,
      fileName
    );
  }

  const details = await inspect(type, filePath, sizeBytes, fileName, tool);
  const sha256 = await sha256OfFile(filePath);
  const id = crypto.randomUUID();
  const objectKey = `uploads/${crypto.randomUUID()}`; // FR-STO-10: no names or user IDs
  const mimeType = FILE_TYPES[type].mimeType;

  await storage.putFile(objectKey, filePath, mimeType);
  try {
    const { rows } = await db.query(
      `INSERT INTO files (id, ${owner.column}, role, object_key, original_name, mime_type,
                          size_bytes, page_count, sha256)
       VALUES ($1, $2, 'input', $3, $4, $5, $6, $7, $8)
       RETURNING id, original_name, mime_type, size_bytes, page_count, expires_at`,
      [id, owner.id, objectKey, fileName, mimeType, sizeBytes, details.pageCount, sha256]
    );
    return toPublicFile(rows[0], type === 'pdf' ? { encrypted: Boolean(details.encrypted) } : {});
  } catch (err) {
    await storage.deleteObject(objectKey).catch(() => {});
    throw err;
  }
}

/** "Remove from workspace": deletes the stored object now. Returns false if not the caller's. */
async function deleteOwnedFile({ db, storage, owner, fileId }) {
  const { rows } = await db.query(
    `SELECT id, object_key FROM files
     WHERE id = $1 AND ${owner.column} = $2 AND deleted_at IS NULL`,
    [fileId, owner.id]
  );
  if (!rows[0]) return false;
  await storage.deleteObject(rows[0].object_key);
  await db.query('UPDATE files SET deleted_at = now() WHERE id = $1', [fileId]);
  return true;
}

module.exports = { ownerOf, inspect, storeUpload, deleteOwnedFile, toPublicFile };
