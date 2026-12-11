/**
 * server/src/controllers/fileController.js
 * POST /files (upload one file for a tool) and DELETE /files/:id (SRS §6.2.1).
 */

const crypto = require('crypto');
const os = require('os');
const path = require('path');
const fsp = require('fs/promises');
const multer = require('multer');
const { HttpError } = require('../utils/httpError');
const { sendSuccess } = require('../utils/respond');
const { sanitizeFileName } = require('../utils/fileName');
const { limitsFor } = require('../config/plans');
const { UPLOAD_TOOLS, isToolOffline } = require('../config/tools');
const { ownerOf, storeUpload, deleteOwnedFile } = require('../services/fileService');

const UPLOAD_DIR = path.join(os.tmpdir(), 'omniconvert-uploads');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MB = 1024 * 1024;

const tierOf = (req) => (req.user ? req.user.plan : 'guest');

/** Receives one file into a private temporary folder, within the caller's plan size limit. */
function receiveFile(req, res) {
  const maxFileBytes = limitsFor(tierOf(req)).maxFileBytes;
  const upload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) =>
        fsp.mkdir(UPLOAD_DIR, { recursive: true }).then(() => cb(null, UPLOAD_DIR), cb),
      // Random temporary name; the user's file name is never used on disk.
      filename: (_req, _file, cb) => cb(null, `${crypto.randomUUID()}.upload`),
    }),
    limits: { fileSize: maxFileBytes, files: 1, fields: 5, fieldSize: 1024, parts: 7 },
    defParamCharset: 'utf8',
  }).single('file');

  return new Promise((resolve, reject) => {
    upload(req, res, (err) => {
      if (!err) return resolve();
      if (err.code === 'LIMIT_FILE_SIZE') {
        const limitMb = Math.round(maxFileBytes / MB);
        return reject(
          new HttpError(413, 'FILE_TOO_LARGE', `Files can be up to ${limitMb} MB on your plan.`, {
            maxFileBytes,
          })
        );
      }
      if (err instanceof multer.MulterError) {
        return reject(
          new HttpError(400, 'INVALID_UPLOAD', 'Send exactly one file in the "file" field.')
        );
      }
      return reject(err);
    });
  });
}

function createFileController({ db, storage }) {
  async function upload(req, res) {
    if (!storage) {
      throw new HttpError(
        503,
        'STORAGE_NOT_CONFIGURED',
        'File storage is not available right now.'
      );
    }
    await receiveFile(req, res);
    const tempFile = req.file;
    try {
      const tool = req.body?.tool;
      if (!Object.hasOwn(UPLOAD_TOOLS, tool ?? '')) {
        throw new HttpError(400, 'TOOL_NOT_AVAILABLE', 'Choose a tool that is available.', [
          { field: 'tool', message: 'Unknown or not yet available tool.' },
        ]);
      }
      if (isToolOffline(tool)) {
        throw new HttpError(
          503,
          'TOOL_TEMPORARILY_UNAVAILABLE',
          'This tool is temporarily unavailable: its document engine is not running on this server.'
        );
      }

      if (!tempFile) {
        throw new HttpError(400, 'INVALID_UPLOAD', 'Send exactly one file in the "file" field.');
      }
      tempFile.originalname = sanitizeFileName(tempFile.originalname);

      const file = await storeUpload({ db, storage, owner: ownerOf(req), tool, tempFile });
      req.log?.info({ fileId: file.id, tool, sizeBytes: file.sizeBytes }, 'file uploaded');
      sendSuccess(res, { file }, 201);
    } finally {
      if (tempFile?.path) await fsp.rm(tempFile.path, { force: true }); // FR-STO-08
    }
  }

  async function remove(req, res) {
    if (!storage) {
      throw new HttpError(
        503,
        'STORAGE_NOT_CONFIGURED',
        'File storage is not available right now.'
      );
    }
    const hasIdentity = Boolean(req.user || req.guest);
    const deleted =
      hasIdentity &&
      UUID.test(req.params.id) &&
      (await deleteOwnedFile({ db, storage, owner: ownerOf(req), fileId: req.params.id }));
    if (!deleted) throw new HttpError(404, 'FILE_NOT_FOUND', 'File not found.');
    res.status(204).end();
  }

  return { upload, remove };
}

module.exports = { createFileController, UPLOAD_DIR };
