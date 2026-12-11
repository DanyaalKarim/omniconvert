/**
 * server/src/services/billingService.js
 * Premium subscriptions (SRS FR-PLN-04…06, A-3). Payment, invoices and tax stay with the
 * provider's hosted pages; OmniConvert stores only the provider's customer and subscription
 * IDs, the status and the period end. The plan changes only from signed webhooks (FR-PLN-05),
 * never from anything the browser says.
 */

const { HttpError } = require('../utils/httpError');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PREMIUM_STATUSES = new Set(['active', 'trialing', 'past_due']);

/**
 * A subscription event in the provider-neutral shape every adapter produces.
 * @typedef {object} SubscriptionEvent
 * @property {string} eventId          provider's event ID (replays are ignored)
 * @property {string} provider         'paddle' | 'mock'
 * @property {string} type             provider's event name, for the record
 * @property {Date}   occurredAt       older events than the stored one are ignored
 * @property {string|null} userId      from the checkout's custom data, when present
 * @property {string} customerId
 * @property {string} subscriptionId
 * @property {'active'|'trialing'|'past_due'|'paused'|'canceled'} status
 * @property {'month'|'year'|null} interval
 * @property {Date|null} currentPeriodEnd
 * @property {boolean} cancelAtPeriodEnd
 */

/** Premium while paid up (or in the provider's grace period), and until a cancelled period ends. */
function isPremium({ status, currentPeriodEnd }, now = new Date()) {
  if (PREMIUM_STATUSES.has(status)) return true;
  return status === 'canceled' && currentPeriodEnd !== null && new Date(currentPeriodEnd) > now;
}

/**
 * Applies one webhook event. Safe to receive twice and out of order.
 * @returns {Promise<'applied'|'duplicate'|'stale'|'unmatched'>}
 */
async function applySubscriptionEvent(client, event) {
  const fresh = await client.query(
    `INSERT INTO billing_events (event_id, provider, event_type) VALUES ($1, $2, $3)
     ON CONFLICT (event_id) DO NOTHING`,
    [event.eventId, event.provider, event.type]
  );
  if (fresh.rowCount === 0) return 'duplicate';

  // Which account: the subscription we already know, else the user named at checkout.
  const known = await client.query(
    'SELECT user_id, last_event_at FROM subscriptions WHERE provider_subscription_id = $1',
    [event.subscriptionId]
  );
  let userId = known.rows[0]?.user_id ?? null;
  if (!userId && event.userId && UUID.test(event.userId)) {
    const user = await client.query('SELECT id FROM users WHERE id = $1', [event.userId]);
    userId = user.rows[0]?.id ?? null;
  }
  if (!userId) return 'unmatched';
  if (known.rows[0] && new Date(known.rows[0].last_event_at) > event.occurredAt) return 'stale';

  await client.query(
    `INSERT INTO subscriptions (user_id, provider, provider_customer_id, provider_subscription_id,
                                billing_interval, status, current_period_end, cancel_at_period_end,
                                last_event_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (user_id) DO UPDATE SET
       provider = EXCLUDED.provider,
       provider_customer_id = EXCLUDED.provider_customer_id,
       provider_subscription_id = EXCLUDED.provider_subscription_id,
       billing_interval = COALESCE(EXCLUDED.billing_interval, subscriptions.billing_interval),
       status = EXCLUDED.status,
       current_period_end = EXCLUDED.current_period_end,
       cancel_at_period_end = EXCLUDED.cancel_at_period_end,
       last_event_at = EXCLUDED.last_event_at
     WHERE subscriptions.last_event_at <= EXCLUDED.last_event_at`,
    [
      userId,
      event.provider,
      event.customerId,
      event.subscriptionId,
      event.interval,
      event.status,
      event.currentPeriodEnd,
      event.cancelAtPeriodEnd,
      event.occurredAt,
    ]
  );
  await client.query('UPDATE users SET plan = $2 WHERE id = $1', [
    userId,
    isPremium(event) ? 'premium' : 'free',
  ]);
  return 'applied';
}

/** Hourly: cancelled subscriptions whose paid period has ended go back to Free (FR-PLN-06). */
async function downgradeLapsedSubscriptions({ db }) {
  const { rowCount } = await db.query(
    `UPDATE users u SET plan = 'free'
     FROM subscriptions s
     WHERE s.user_id = u.id AND u.plan = 'premium'
       AND s.status NOT IN ('active', 'trialing', 'past_due')
       AND (s.current_period_end IS NULL OR s.current_period_end <= now())`
  );
  return { plansDowngraded: rowCount };
}

async function findSubscription(db, userId) {
  const { rows } = await db.query('SELECT * FROM subscriptions WHERE user_id = $1', [userId]);
  return rows[0] ?? null;
}

/** What the account page shows. */
function toPublicSubscription(row) {
  if (!row) return null;
  return {
    status: row.status,
    interval: row.billing_interval,
    currentPeriodEnd: row.current_period_end,
    cancelAtPeriodEnd: row.cancel_at_period_end || row.status === 'canceled',
  };
}

const billingUnavailable = () =>
  new HttpError(503, 'BILLING_UNAVAILABLE', 'Upgrading is not available right now.');

module.exports = {
  isPremium,
  applySubscriptionEvent,
  downgradeLapsedSubscriptions,
  findSubscription,
  toPublicSubscription,
  billingUnavailable,
};
