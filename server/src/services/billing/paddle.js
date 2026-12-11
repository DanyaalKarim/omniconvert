/**
 * server/src/services/billing/paddle.js
 * Paddle Billing adapter (SRS EIR-SW-6). Paddle is the merchant of record: it takes the
 * payment, handles tax and sends signed webhooks. Uses three calls of its REST API:
 *   POST /transactions                         → hosted checkout URL
 *   POST /customers/{id}/portal-sessions        → hosted customer portal (FR-PLN-06)
 *   webhooks with the Paddle-Signature header   → subscription state (FR-PLN-05)
 * Checkout needs a "default payment link" set in Paddle → Checkout settings.
 */

const crypto = require('crypto');
const { HttpError } = require('../../utils/httpError');

const API_BASE = {
  sandbox: 'https://sandbox-api.paddle.com',
  production: 'https://api.paddle.com',
};
const SIGNATURE_TOLERANCE_SECONDS = 300;
const SUBSCRIPTION_STATUSES = new Set(['active', 'trialing', 'past_due', 'paused', 'canceled']);

class WebhookSignatureError extends Error {
  constructor(message) {
    super(message);
    this.name = 'WebhookSignatureError';
  }
}

function createPaddleProvider(paddle, { fetchImpl = fetch, now = () => Date.now() } = {}) {
  const base = API_BASE[paddle.environment];

  async function call(path, body) {
    let response;
    try {
      response = await fetchImpl(`${base}${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${paddle.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      response = null;
    }
    const json = response ? await response.json().catch(() => ({})) : {};
    if (!response?.ok) {
      throw new HttpError(
        502,
        'BILLING_PROVIDER_ERROR',
        'The payment provider could not be reached. Please try again in a moment.'
      );
    }
    return json.data;
  }

  /** A hosted checkout for Premium, tagged with our user ID so the webhook finds the account. */
  async function createCheckout({ user, interval, customerId }) {
    const data = await call('/transactions', {
      items: [{ price_id: paddle.prices[interval], quantity: 1 }],
      ...(customerId ? { customer_id: customerId } : {}),
      custom_data: { user_id: user.id },
      collection_mode: 'automatic',
    });
    const url = data?.checkout?.url;
    if (typeof url !== 'string') {
      throw new HttpError(502, 'BILLING_PROVIDER_ERROR', 'The checkout could not be opened.');
    }
    return { url };
  }

  async function createPortal({ customerId, subscriptionId }) {
    const data = await call(`/customers/${encodeURIComponent(customerId)}/portal-sessions`, {
      subscription_ids: subscriptionId ? [subscriptionId] : [],
    });
    const url = data?.urls?.general?.overview;
    if (typeof url !== 'string') {
      throw new HttpError(502, 'BILLING_PROVIDER_ERROR', 'The billing portal could not be opened.');
    }
    return { url };
  }

  /** "ts=1671552777;h1=abc…" — HMAC-SHA256 of "<ts>:<raw body>" with the webhook secret. */
  function verifySignature(rawBody, header) {
    if (typeof header !== 'string') throw new WebhookSignatureError('missing signature');
    const parts = header.split(';').map((part) => part.split('='));
    const ts = parts.find(([key]) => key === 'ts')?.[1];
    const signatures = parts.filter(([key]) => key === 'h1').map(([, value]) => value);
    if (!/^\d+$/.test(ts ?? '') || signatures.length === 0) {
      throw new WebhookSignatureError('malformed signature');
    }
    if (Math.abs(now() / 1000 - Number(ts)) > SIGNATURE_TOLERANCE_SECONDS) {
      throw new WebhookSignatureError('signature too old');
    }
    const expected = crypto
      .createHmac('sha256', paddle.webhookSecret)
      .update(`${ts}:`)
      .update(rawBody)
      .digest();
    const valid = signatures.some((signature) => {
      const given = Buffer.from(signature, 'hex');
      return given.length === expected.length && crypto.timingSafeEqual(given, expected);
    });
    if (!valid) throw new WebhookSignatureError('signature mismatch');
  }

  /**
   * Checks the signature, then returns a subscription event, or null for events we don't use.
   * @returns {import('../billingService').SubscriptionEvent|null}
   */
  function parseWebhook(rawBody, headers) {
    verifySignature(rawBody, headers['paddle-signature']);
    let body;
    try {
      body = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new WebhookSignatureError('not JSON');
    }
    if (!String(body.event_type).startsWith('subscription.')) return null;
    const data = body.data ?? {};
    if (!SUBSCRIPTION_STATUSES.has(data.status) || !data.id || !data.customer_id) return null;
    const interval = data.billing_cycle?.interval;
    const periodEnd = data.current_billing_period?.ends_at;
    return {
      eventId: String(body.event_id),
      provider: 'paddle',
      type: String(body.event_type),
      occurredAt: new Date(body.occurred_at),
      userId: typeof data.custom_data?.user_id === 'string' ? data.custom_data.user_id : null,
      customerId: String(data.customer_id),
      subscriptionId: String(data.id),
      status: data.status,
      interval: interval === 'month' || interval === 'year' ? interval : null,
      currentPeriodEnd: periodEnd ? new Date(periodEnd) : null,
      cancelAtPeriodEnd: data.scheduled_change?.action === 'cancel',
    };
  }

  return { name: 'paddle', createCheckout, createPortal, parseWebhook };
}

module.exports = { createPaddleProvider, WebhookSignatureError };
