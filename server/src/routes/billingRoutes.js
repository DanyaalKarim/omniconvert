/**
 * server/src/routes/billingRoutes.js
 * Premium billing (SRS §6.2.1, FR-PLN). The webhook is mounted separately in app.js, before the
 * JSON parser, because its signature covers the exact bytes Paddle sent.
 */

const express = require('express');
const { z } = require('zod');
const { validateBody } = require('../middleware/validate');
const { requireUser } = require('../middleware/authMiddleware');

const intervalSchema = z.object({ interval: z.enum(['month', 'year']) }).strict();

function createBillingRouter({ billing }) {
  const router = express.Router();
  router.get('/billing/plans', billing.plans);
  router.get('/billing/subscription', requireUser, billing.subscription);
  router.post('/billing/checkout', requireUser, validateBody(intervalSchema), billing.checkout);
  router.post('/billing/portal', requireUser, billing.portal);
  router.post(
    '/billing/mock/complete',
    requireUser,
    validateBody(intervalSchema),
    billing.mockComplete
  );
  router.post('/billing/mock/cancel', requireUser, billing.mockCancel);
  return router;
}

module.exports = { createBillingRouter };
