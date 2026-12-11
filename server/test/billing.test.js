/**
 * Phase 14 — Premium billing (SRS FR-PLN-03…07): signed Paddle webhooks, idempotency, event
 * order, lapse, checkout/portal calls with a stand-in Paddle API, and the development mock.
 */
import crypto from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createPaddleProvider } from '../src/services/billing/paddle.js';
import { createMockProvider } from '../src/services/billing/mock.js';
import { downgradeLapsedSubscriptions, isPremium } from '../src/services/billingService.js';
import { createTestDatabase, testDatabaseUrl } from './helpers/testDatabase.mjs';

const WEBHOOK_SECRET = 'pdl_ntfset_test_secret';
const base = {
  nodeEnv: 'test',
  isProduction: false,
  trustProxy: 0,
  clientUrl: 'http://localhost:3000',
  jwtSecret: 'j'.repeat(48),
  jwtSecretPrevious: null,
  guestSessionSecret: 'g'.repeat(48),
};
const paddleConfig = {
  apiKey: 'pdl_sdbx_apikey_test',
  webhookSecret: WEBHOOK_SECRET,
  environment: 'sandbox',
  prices: { month: 'pri_month', year: 'pri_year' },
};
const PASSWORD = 'violet-harbour-42';

function sign(body, { secret = WEBHOOK_SECRET, ts = Math.floor(Date.now() / 1000) } = {}) {
  const h1 = crypto.createHmac('sha256', secret).update(`${ts}:${body}`).digest('hex');
  return `ts=${ts};h1=${h1}`;
}
function subscriptionEvent(userId, overrides = {}) {
  const {
    status = 'active',
    occurredAt = new Date(),
    eventId = `evt_${crypto.randomUUID()}`,
    ...data
  } = overrides;
  return JSON.stringify({
    event_id: eventId,
    event_type: `subscription.${status === 'active' ? 'activated' : 'updated'}`,
    occurred_at: occurredAt.toISOString(),
    data: {
      id: data.subscriptionId ?? 'sub_01',
      status,
      customer_id: 'ctm_01',
      custom_data: { user_id: userId },
      billing_cycle: { interval: 'year', frequency: 1 },
      current_billing_period: {
        starts_at: new Date().toISOString(),
        ends_at: (data.periodEnd ?? new Date(Date.now() + 365 * 86_400_000)).toISOString(),
      },
      scheduled_change: data.cancelling ? { action: 'cancel' } : null,
    },
  });
}

describe('premium rule', () => {
  it('counts paid, grace and not-yet-ended cancelled periods as Premium', () => {
    const later = new Date(Date.now() + 86_400_000);
    const earlier = new Date(Date.now() - 86_400_000);
    expect(isPremium({ status: 'active', currentPeriodEnd: null })).toBe(true);
    expect(isPremium({ status: 'past_due', currentPeriodEnd: earlier })).toBe(true);
    expect(isPremium({ status: 'canceled', currentPeriodEnd: later })).toBe(true);
    expect(isPremium({ status: 'canceled', currentPeriodEnd: earlier })).toBe(false);
    expect(isPremium({ status: 'paused', currentPeriodEnd: later })).toBe(false);
  });
});

describe('Paddle signature', () => {
  const paddle = createPaddleProvider(paddleConfig, { fetchImpl: () => {} });
  const body = Buffer.from(subscriptionEvent('00000000-0000-4000-8000-000000000000'));

  it('accepts a correct signature and refuses tampering, old and foreign ones', () => {
    expect(paddle.parseWebhook(body, { 'paddle-signature': sign(body) })).toMatchObject({
      provider: 'paddle',
      status: 'active',
      interval: 'year',
    });
    const tampered = Buffer.from(body.toString().replace('active', 'trialing'));
    expect(() => paddle.parseWebhook(tampered, { 'paddle-signature': sign(body) })).toThrow();
    const old = sign(body, { ts: Math.floor(Date.now() / 1000) - 3600 });
    expect(() => paddle.parseWebhook(body, { 'paddle-signature': old })).toThrow();
    expect(() =>
      paddle.parseWebhook(body, { 'paddle-signature': sign(body, { secret: 'other' }) })
    ).toThrow();
    expect(() => paddle.parseWebhook(body, {})).toThrow();
  });
});

describe.skipIf(!testDatabaseUrl)('billing API', () => {
  let database;
  let app;
  let mockApp;
  const paddleCalls = [];
  let counter = 0;

  const fetchImpl = async (url, init) => {
    paddleCalls.push({ url, body: JSON.parse(init.body), auth: init.headers.Authorization });
    if (url.endsWith('/transactions')) {
      return Response.json({
        data: { checkout: { url: 'https://pay.example/checkout?_ptxn=txn_1' } },
      });
    }
    return Response.json({ data: { urls: { general: { overview: 'https://portal.example/o' } } } });
  };
  async function signedIn(target = app) {
    const agent = request.agent(target);
    const res = await agent
      .post('/api/v1/auth/register')
      .send({ email: `bill${Date.now()}${counter++}@example.com`, password: PASSWORD });
    return { agent, userId: res.body.user.id };
  }
  const deliver = (body, signature = sign(body)) =>
    request(app)
      .post('/api/v1/billing/webhook')
      .set('Content-Type', 'application/json')
      .set('Paddle-Signature', signature)
      .send(body);
  const planOf = async (userId) =>
    (await database.pool.query('SELECT plan FROM users WHERE id = $1', [userId])).rows[0].plan;

  beforeAll(async () => {
    database = await createTestDatabase();
    const rateLimits = { authPerMinute: 10_000, globalPerMinute: 10_000 };
    app = createApp({
      config: { ...base, billing: { provider: 'paddle', paddle: paddleConfig } },
      db: database.pool,
      billingProvider: createPaddleProvider(paddleConfig, { fetchImpl }),
      rateLimits,
    });
    mockApp = createApp({
      config: { ...base, billing: { provider: 'mock' } },
      db: database.pool,
      billingProvider: createMockProvider({ clientUrl: base.clientUrl }),
      rateLimits,
    });
  }, 60000);
  afterAll(() => database?.destroy());

  it('publishes prices and plan limits for the Pricing page', async () => {
    const res = await request(app).get('/api/v1/billing/plans');
    expect(res.body.billingAvailable).toBe(true);
    expect(res.body.prices.month.amount).toBe(7);
    expect(res.body.plans.premium.shareLinks).toBe(true);
    expect(res.body.plans.guest.shareLinks).toBe(false);
  });

  it('opens a Paddle checkout tagged with the account, never sending card details', async () => {
    const { agent, userId } = await signedIn();
    const res = await agent.post('/api/v1/billing/checkout').send({ interval: 'year' });
    expect(res.status).toBe(200);
    expect(res.body.url).toBe('https://pay.example/checkout?_ptxn=txn_1');
    const call = paddleCalls.at(-1);
    expect(call.url).toBe('https://sandbox-api.paddle.com/transactions');
    expect(call.auth).toBe('Bearer pdl_sdbx_apikey_test');
    expect(call.body).toMatchObject({
      items: [{ price_id: 'pri_year', quantity: 1 }],
      custom_data: { user_id: userId },
    });
    expect((await agent.post('/api/v1/billing/checkout').send({ interval: 'week' })).status).toBe(
      400
    );
    expect(
      (await request(app).post('/api/v1/billing/checkout').send({ interval: 'year' })).status
    ).toBe(401);
  });

  it('upgrades only on a signed webhook, once, and ignores older events', async () => {
    const { agent, userId } = await signedIn();
    const forged = subscriptionEvent(userId);
    expect((await deliver(forged, sign(forged, { secret: 'guess' }))).status).toBe(401);
    expect(await planOf(userId)).toBe('free');

    const activated = subscriptionEvent(userId, {
      eventId: 'evt_activate_1',
      subscriptionId: 'sub_a',
    });
    const first = await deliver(activated);
    expect(first.body.result).toBe('applied');
    expect(await planOf(userId)).toBe('premium');
    expect((await deliver(activated)).body.result).toBe('duplicate');

    const stale = subscriptionEvent(userId, {
      status: 'canceled',
      subscriptionId: 'sub_a',
      occurredAt: new Date(Date.now() - 3600_000),
      periodEnd: new Date(Date.now() - 1000),
    });
    expect((await deliver(stale)).body.result).toBe('stale');
    expect(await planOf(userId)).toBe('premium');

    const me = await agent.get('/api/v1/billing/subscription');
    expect(me.body).toMatchObject({
      plan: 'premium',
      subscription: { status: 'active', interval: 'year', cancelAtPeriodEnd: false },
    });
    const portal = await agent.post('/api/v1/billing/portal');
    expect(portal.body.url).toBe('https://portal.example/o');
    expect(paddleCalls.at(-1).url).toBe(
      'https://sandbox-api.paddle.com/customers/ctm_01/portal-sessions'
    );
  });

  it('keeps Premium until a cancelled period ends, then the hourly job downgrades', async () => {
    const { userId } = await signedIn();
    await deliver(subscriptionEvent(userId, { subscriptionId: 'sub_b' }));
    await deliver(
      subscriptionEvent(userId, {
        status: 'canceled',
        subscriptionId: 'sub_b',
        periodEnd: new Date(Date.now() + 86_400_000),
      })
    );
    expect(await planOf(userId)).toBe('premium');
    await database.pool.query(
      `UPDATE subscriptions SET current_period_end = now() - interval '1 minute' WHERE user_id = $1`,
      [userId]
    );
    const result = await downgradeLapsedSubscriptions({ db: database.pool });
    expect(result.plansDowngraded).toBeGreaterThanOrEqual(1);
    expect(await planOf(userId)).toBe('free');
  });

  it('ignores events it cannot match to an account, and other event types', async () => {
    const unknown = subscriptionEvent('11111111-1111-4111-8111-111111111111', {
      subscriptionId: 'sub_unknown',
    });
    expect((await deliver(unknown)).body.result).toBe('unmatched');
    const other = JSON.stringify({
      event_id: 'evt_tx',
      event_type: 'transaction.completed',
      data: {},
    });
    expect((await deliver(other)).body.result).toBe('ignored');
  });

  it('mock provider: "pay" and "cancel" without real payments (development only)', async () => {
    const { agent, userId } = await signedIn(mockApp);
    const checkout = await agent.post('/api/v1/billing/checkout').send({ interval: 'month' });
    expect(checkout.body.url).toBe(
      'http://localhost:3000/billing/mock?action=checkout&interval=month'
    );
    expect(
      (await agent.post('/api/v1/billing/mock/complete').send({ interval: 'month' })).status
    ).toBe(200);
    expect(await planOf(userId)).toBe('premium');
    expect((await agent.post('/api/v1/billing/checkout').send({ interval: 'year' })).status).toBe(
      409
    );
    await agent.post('/api/v1/billing/mock/cancel');
    const sub = (await agent.get('/api/v1/billing/subscription')).body.subscription;
    expect(sub.cancelAtPeriodEnd).toBe(true);
    expect(await planOf(userId)).toBe('premium'); // until the period ends

    // The Paddle app has no mock endpoints.
    const { agent: real } = await signedIn();
    expect(
      (await real.post('/api/v1/billing/mock/complete').send({ interval: 'month' })).status
    ).toBe(503);
  });
});
