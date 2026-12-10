/**
 * server/src/routes/authRoutes.js
 * /api/v1/auth/* and /api/v1/account (SRS §6.2.1).
 */

const express = require('express');
const { validateBody } = require('../middleware/validate');
const { requireUser } = require('../middleware/authMiddleware');
const {
  registerSchema,
  loginSchema,
  deleteAccountSchema,
  updateAccountSchema,
} = require('../validators/authValidators');
const { createAuthController } = require('../controllers/authController');

function createAuthRouter({ db, config, authLimiter }) {
  const router = express.Router();
  const auth = createAuthController({ db, config });

  router.post('/auth/register', authLimiter, validateBody(registerSchema), auth.register);
  router.post('/auth/login', authLimiter, validateBody(loginSchema), auth.login);
  router.post('/auth/logout', auth.logout);
  router.get('/auth/me', requireUser, auth.me);
  router.patch('/account', requireUser, validateBody(updateAccountSchema), auth.updateAccount);
  router.delete('/account', requireUser, validateBody(deleteAccountSchema), auth.deleteAccount);

  return router;
}

module.exports = { createAuthRouter };
