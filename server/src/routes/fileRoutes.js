/**
 * server/src/routes/fileRoutes.js
 * /api/v1/files (SRS §6.2.1). Guests get a session on their first upload (FR-GST-02).
 */

const express = require('express');
const { createFileController } = require('../controllers/fileController');

function createFileRouter({ db, storage, ensureGuestSession, uploadLimiter }) {
  const router = express.Router();
  const files = createFileController({ db, storage });

  router.post('/files', uploadLimiter, ensureGuestSession, files.upload);
  router.delete('/files/:id', files.remove);

  return router;
}

module.exports = { createFileRouter };
