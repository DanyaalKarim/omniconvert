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
  changePasswordSchema,
} = require('../validators/authValidators');
const { createAuthController } = require('../controllers/authController');

function createAuthRouter({ db, config, storage, authLimiter, googleClient }) {
  const router = express.Router();
  const auth = createAuthController({ db, config, storage, googleClient });

  router.post('/auth/register', authLimiter, validateBody(registerSchema), auth.register);
  router.post('/auth/login', authLimiter, validateBody(loginSchema), auth.login);
  router.post('/auth/logout', auth.logout);
  router.post('/auth/logout-all', requireUser, auth.logoutEverywhere);
  router.get('/auth/me', requireUser, auth.me);
  router.get('/auth/providers', auth.providers);
  router.get('/auth/google/start', authLimiter, auth.googleStart);
  router.get('/auth/google/callback', authLimiter, auth.googleCallback);
  router.post(
    '/account/password',
    authLimiter,
    requireUser,
    validateBody(changePasswordSchema),
    auth.changePassword
  );
  router.patch('/account', requireUser, validateBody(updateAccountSchema), auth.updateAccount);
  router.delete('/account', requireUser, validateBody(deleteAccountSchema), auth.deleteAccount);

  return router;
}

module.exports = { createAuthRouter };
