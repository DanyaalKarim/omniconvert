/**
 * server/src/routes/shareRoutes.js
 * Share links (SRS §6.2.1, FR-SHR). Creating and revoking need the owner's account; opening a
 * link needs only the token. Public lookups share the upload rate limit per IP.
 */

const express = require('express');
const { requireUser } = require('../middleware/authMiddleware');
const { createShareController } = require('../controllers/shareController');

function createShareRouter({ db, storage, config, publicLimiter }) {
  const router = express.Router();
  const shares = createShareController({ db, storage, config });

  router.post('/tasks/:id/share', requireUser, shares.create);
  router.delete('/tasks/:id/share', requireUser, shares.stopSharing);
  router.delete('/shares/:token', requireUser, shares.revoke);
  router.get('/shares/:token', publicLimiter, shares.show);
  router.get('/shares/:token/download', publicLimiter, shares.download);

  return router;
}

module.exports = { createShareRouter };
