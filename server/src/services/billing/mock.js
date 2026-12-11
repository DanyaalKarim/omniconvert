/**
 * server/src/services/billing/mock.js
 * Development stand-in for the payment provider (refused in production by config/env.js).
 * "Checkout" and "portal" are pages of the local website that call /billing/mock/*; those
 * endpoints apply the same subscription events a real webhook would. No payment is taken.
 */

const crypto = require('crypto');

function createMockProvider({ clientUrl }) {
  const base = clientUrl.replace(/\/+$/, '');
  return {
    name: 'mock',
    async createCheckout({ interval }) {
      return { url: `${base}/billing/mock?action=checkout&interval=${interval}` };
    },
    async createPortal() {
      return { url: `${base}/billing/mock?action=portal` };
    },
    parseWebhook() {
      return null; // the mock has no webhooks: see /billing/mock/*
    },
    /** A subscription event as the provider would send it. */
    event({ userId, existing, status, interval, cancelAtPeriodEnd = false }) {
      const periodEnd = new Date(Date.now() + (interval === 'year' ? 365 : 30) * 86_400_000);
      return {
        eventId: `mock_${crypto.randomUUID()}`,
        provider: 'mock',
        type: `subscription.${status}`,
        occurredAt: new Date(),
        userId,
        customerId: existing?.provider_customer_id ?? `mock_ctm_${userId.slice(0, 8)}`,
        subscriptionId: existing?.provider_subscription_id ?? `mock_sub_${crypto.randomUUID()}`,
        status,
        interval: interval ?? existing?.billing_interval ?? 'month',
        currentPeriodEnd: existing?.current_period_end ?? periodEnd,
        cancelAtPeriodEnd,
      };
    },
  };
}

module.exports = { createMockProvider };
