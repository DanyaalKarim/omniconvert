/**
 * server/src/controllers/billingController.js
 * GET /billing/plans, GET /billing/subscription, POST /billing/checkout, POST /billing/portal,
 * POST /billing/webhook, and in development POST /billing/mock/{complete,cancel}
 * (SRS FR-PLN-03…07, §6.2.1).
 */

const { HttpError } = require('../utils/httpError');
const { sendSuccess } = require('../utils/respond');
const { withTransaction } = require('../utils/transaction');
const { PLAN_LIMITS, PREMIUM_PRICES } = require('../config/plans');
const { createPaddleProvider } = require('../services/billing/paddle');
const { createMockProvider } = require('../services/billing/mock');
const {
  applySubscriptionEvent,
  findSubscription,
  toPublicSubscription,
  billingUnavailable,
} = require('../services/billingService');

function createBillingProvider(config, overrides = {}) {
  if (!config.billing) return null;
  if (config.billing.provider === 'paddle') {
    return createPaddleProvider(config.billing.paddle, overrides);
  }
  if (config.billing.provider === 'mock' && !config.isProduction) {
    return createMockProvider({ clientUrl: config.clientUrl });
  }
  return null;
}

/** The limits a visitor can compare on the Pricing page (FR-PLN-03), straight from config. */
function publicLimits(limits) {
  return {
    maxFileBytes: limits.maxFileBytes,
    maxTaskBytes: limits.maxTaskBytes,
    maxFilesPerTask: limits.maxFilesPerTask,
    tasksPer24h: limits.tasksPer24h,
    concurrentTasks: limits.concurrentTasks,
    processingTimeoutSeconds: limits.processingTimeoutSeconds,
    historyDays: limits.historyDays,
    shareLinks: limits.shareLinks,
  };
}

function createBillingController({ db, config, provider }) {
  const requireProvider = () => {
    if (!provider) throw billingUnavailable();
    return provider;
  };

  function plans(_req, res) {
    res.setHeader('Cache-Control', 'public, max-age=300');
    sendSuccess(res, {
      billingAvailable: Boolean(provider),
      prices: PREMIUM_PRICES,
      plans: Object.fromEntries(
        Object.entries(PLAN_LIMITS).map(([tier, limits]) => [tier, publicLimits(limits)])
      ),
    });
  }

  async function subscription(req, res) {
    const row = await findSubscription(db, req.user.id);
    sendSuccess(res, {
      plan: req.user.plan,
      billingAvailable: Boolean(provider),
      subscription: toPublicSubscription(row),
    });
  }

  async function checkout(req, res) {
    const billing = requireProvider();
    const existing = await findSubscription(db, req.user.id);
    if (req.user.plan === 'premium' && existing && existing.status !== 'canceled') {
      throw new HttpError(409, 'ALREADY_PREMIUM', 'You already have Premium.');
    }
    const { url } = await billing.createCheckout({
      user: req.user,
      interval: req.body.interval,
      customerId: existing?.provider === billing.name ? existing.provider_customer_id : null,
    });
    req.log?.info({ userId: req.user.id, interval: req.body.interval }, 'checkout opened');
    sendSuccess(res, { url });
  }

  async function portal(req, res) {
    const billing = requireProvider();
    const existing = await findSubscription(db, req.user.id);
    if (!existing) {
      throw new HttpError(404, 'NO_SUBSCRIPTION', 'There is no subscription to manage yet.');
    }
    const { url } = await billing.createPortal({
      customerId: existing.provider_customer_id,
      subscriptionId: existing.provider_subscription_id,
    });
    sendSuccess(res, { url });
  }

  /** FR-PLN-05: only signed provider events change a plan. */
  async function webhook(req, res) {
    const billing = requireProvider();
    let event;
    try {
      event = billing.parseWebhook(req.body, req.headers);
    } catch (err) {
      if (err?.name === 'WebhookSignatureError') {
        req.log?.warn({ reason: err.message }, 'billing webhook refused');
        throw new HttpError(401, 'INVALID_SIGNATURE', 'Webhook signature is not valid.');
      }
      throw err;
    }
    if (!event) return sendSuccess(res, { received: true, result: 'ignored' });
    const result = await withTransaction(db, (client) => applySubscriptionEvent(client, event));
    req.log?.info({ type: event.type, result }, 'billing webhook');
    return sendSuccess(res, { received: true, result });
  }

  /** Development only: stands in for "paid" and "cancelled in the portal". */
  async function mockEvent(req, res, status) {
    if (provider?.name !== 'mock' || config.isProduction) throw billingUnavailable();
    const existing = await findSubscription(db, req.user.id);
    if (status === 'canceled' && !existing) {
      throw new HttpError(404, 'NO_SUBSCRIPTION', 'There is no subscription to cancel.');
    }
    const event = provider.event({
      userId: req.user.id,
      existing: status === 'active' ? null : existing,
      status: status === 'canceled' ? 'active' : status,
      interval: req.body?.interval,
      cancelAtPeriodEnd: status === 'canceled',
    });
    const result = await withTransaction(db, (client) => applySubscriptionEvent(client, event));
    sendSuccess(res, { result });
  }

  return {
    plans,
    subscription,
    checkout,
    portal,
    webhook,
    mockComplete: (req, res) => mockEvent(req, res, 'active'),
    mockCancel: (req, res) => mockEvent(req, res, 'canceled'),
  };
}

module.exports = { createBillingController, createBillingProvider };
