/**
 * Phase 2 — auth and guest sessions API against a throwaway schema
 * (SRS FR-AUTH-01…08, 14, 16; FR-GST-02, 07; NFR-SEC-02, 03, 06).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createTestDatabase, testDatabaseUrl } from './helpers/testDatabase.mjs';

const config = {
  nodeEnv: 'test',
  isProduction: false,
  trustProxy: 0,
  clientUrl: 'http://localhost:5173',
  jwtSecret: 'j'.repeat(48),
  jwtSecretPrevious: null,
  guestSessionSecret: 'g'.repeat(48),
};
const PASSWORD = 'violet-harbour-42';

/** Adds test-only routes that use the guest middleware the Phase 3 upload API will use. */
const extendRoutes = (router, { ensureGuestSession }) => {
  router.get('/test/identity', ensureGuestSession, (req, res) =>
    res.json({ guestId: req.guest?.id ?? null, userId: req.user?.id ?? null })
  );
};

const cookieNamed = (res, name) =>
  (res.headers['set-cookie'] ?? []).find((cookie) => cookie.startsWith(`${name}=`));

describe.skipIf(!testDatabaseUrl)('auth and guest sessions API', () => {
  let database;
  let app;
  const db = () => database.pool;
  let counter = 0;
  const uniqueEmail = () => `user${Date.now()}${counter++}@example.com`;

  beforeAll(async () => {
    database = await createTestDatabase();
    app = createApp({
      config,
      db: database.pool,
      rateLimits: { authPerMinute: 10_000, globalPerMinute: 10_000 },
      extendRoutes,
    });
  }, 60000);

  afterAll(() => database?.destroy());

  describe('POST /auth/register', () => {
    it('creates the account, signs in with a secure cookie and never returns the hash', async () => {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({ email: '  New.User@Example.COM ', password: PASSWORD, name: ' Ada ' });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.user).toMatchObject({
        email: 'new.user@example.com',
        name: 'Ada',
        plan: 'free',
        themePreference: 'system',
      });
      // signInMethods says whether a password exists; the hash itself must never appear.
      expect(JSON.stringify(res.body)).not.toMatch(/password_?hash|\$2[aby]\$/i);

      const cookie = cookieNamed(res, 'oc_auth');
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/SameSite=Lax/);
      expect(cookie).toMatch(/Max-Age=604800/);

      const { rows } = await db().query('SELECT password_hash FROM users WHERE email = $1', [
        'new.user@example.com',
      ]);
      expect(rows[0].password_hash).toMatch(/^\$2b\$12\$/); // bcrypt, cost 12
    });

    it('treats emails case-insensitively when checking for duplicates', async () => {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({ email: 'NEW.USER@example.com', password: PASSWORD });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('EMAIL_TAKEN');
    });

    it('rejects short and common passwords with field details', async () => {
      const short = await request(app)
        .post('/api/v1/auth/register')
        .send({ email: uniqueEmail(), password: 'short' });
      const common = await request(app)
        .post('/api/v1/auth/register')
        .send({ email: uniqueEmail(), password: 'Password123' });

      for (const res of [short, common]) {
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
        expect(res.body.error.details[0].field).toBe('password');
      }
    });

    it('answers malformed JSON with INVALID_JSON', async () => {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .set('Content-Type', 'application/json')
        .send('{"email":');
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_JSON');
    });
  });

  describe('login, current user and logout', () => {
    const email = `login${Date.now()}@example.com`;

    beforeAll(async () => {
      await request(app).post('/api/v1/auth/register').send({ email, password: PASSWORD });
    });

    it('gives the same answer for a wrong password and an unknown email', async () => {
      const wrongPassword = await request(app)
        .post('/api/v1/auth/login')
        .send({ email, password: 'not-the-password' });
      const unknownEmail = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'nobody@example.com', password: 'not-the-password' });

      expect(wrongPassword.status).toBe(401);
      expect(unknownEmail.status).toBe(401);
      expect(wrongPassword.body).toEqual(unknownEmail.body);
      expect(wrongPassword.body.error).toEqual({
        code: 'INVALID_CREDENTIALS',
        message: 'Email or password is incorrect.',
      });
    });

    it('signs in (any email capitalisation) and returns profile, limits and usage', async () => {
      const agent = request.agent(app);
      const login = await agent
        .post('/api/v1/auth/login')
        .send({ email: email.toUpperCase(), password: PASSWORD });
      expect(login.status).toBe(200);
      expect(login.body.user.email).toBe(email);

      const me = await agent.get('/api/v1/auth/me');
      expect(me.status).toBe(200);
      expect(me.body.user.email).toBe(email);
      expect(me.body.limits.tasksPer24h).toBe(30);
      expect(me.body.usage).toEqual({ tasksLast24h: 0, tasksRemaining: 30 });
    });

    it('accepts the token as a Bearer header for non-browser clients', async () => {
      const login = await request(app)
        .post('/api/v1/auth/login')
        .send({ email, password: PASSWORD });
      const token = cookieNamed(login, 'oc_auth').split(';')[0].split('=')[1];

      const me = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);
      expect(me.status).toBe(200);

      const tampered = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${token.slice(0, -2)}xx`);
      expect(tampered.status).toBe(401);
    });

    it('requires sign-in for /auth/me', async () => {
      const res = await request(app).get('/api/v1/auth/me');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('AUTH_REQUIRED');
    });

    it('logs out with 204 and clears the cookie', async () => {
      const agent = request.agent(app);
      await agent.post('/api/v1/auth/login').send({ email, password: PASSWORD });

      const logout = await agent.post('/api/v1/auth/logout');
      expect(logout.status).toBe(204);
      expect(cookieNamed(logout, 'oc_auth')).toMatch(/Expires=Thu, 01 Jan 1970/);
      expect((await agent.get('/api/v1/auth/me')).status).toBe(401);
    });
  });

  describe('guest sessions', () => {
    it('issues a signed guest cookie on first use and keeps the same session', async () => {
      const agent = request.agent(app);
      const first = await agent.get('/api/v1/test/identity');
      const cookie = cookieNamed(first, 'oc_guest');
      expect(cookie).toMatch(/HttpOnly/);
      expect(cookie).toMatch(/Max-Age=86400/);
      expect(first.body.guestId).toMatch(/^[0-9a-f-]{36}$/);

      const second = await agent.get('/api/v1/test/identity');
      expect(second.body.guestId).toBe(first.body.guestId);
      expect(cookieNamed(second, 'oc_guest')).toBeUndefined();

      const { rows } = await db().query('SELECT ip_hash FROM guest_sessions WHERE id = $1', [
        first.body.guestId,
      ]);
      expect(rows[0].ip_hash).not.toMatch(/\d+\.\d+\.\d+\.\d+|::/);
    });

    it('ignores a forged guest cookie and starts a new session', async () => {
      const first = await request(app).get('/api/v1/test/identity');
      const [id] = cookieNamed(first, 'oc_guest').split(';')[0].split('=')[1].split('.');
      const forged = await request(app)
        .get('/api/v1/test/identity')
        .set('Cookie', `oc_guest=${id}.forgedsignature`);
      expect(forged.body.guestId).not.toBe(first.body.guestId);
    });

    it('moves unexpired guest tasks and usage to the account on sign-up (FR-GST-07)', async () => {
      const agent = request.agent(app);
      const { guestId } = (await agent.get('/api/v1/test/identity')).body;
      await db().query(
        `INSERT INTO history (guest_session_id, tool, expires_at)
         VALUES ($1, 'merge-pdf', now() + interval '1 hour'),
                ($1, 'word-to-pdf', now() - interval '1 minute')`,
        [guestId]
      );
      await db().query(
        `INSERT INTO usage_events (guest_session_id, tool) VALUES ($1, 'merge-pdf')`,
        [guestId]
      );

      const register = await agent
        .post('/api/v1/auth/register')
        .send({ email: uniqueEmail(), password: PASSWORD });
      expect(register.status).toBe(201);
      expect(cookieNamed(register, 'oc_guest')).toMatch(/Expires=Thu, 01 Jan 1970/);

      const userId = register.body.user.id;
      const { rows } = await db().query(
        `SELECT tool, user_id, guest_session_id FROM history
         WHERE user_id = $1 OR guest_session_id = $2 ORDER BY tool`,
        [userId, guestId]
      );
      expect(rows).toEqual([
        { tool: 'merge-pdf', user_id: userId, guest_session_id: null },
        { tool: 'word-to-pdf', user_id: null, guest_session_id: guestId }, // expired: stays
      ]);

      const me = await agent.get('/api/v1/auth/me');
      expect(me.body.usage.tasksLast24h).toBe(1); // signing up does not reset the count

      const identity = await agent.get('/api/v1/test/identity');
      expect(identity.body).toEqual({ guestId: null, userId });
    });
  });

  describe('PATCH /account (FR-AUTH-13, appearance)', () => {
    it('updates the display name and theme preference', async () => {
      const agent = request.agent(app);
      await agent.post('/api/v1/auth/register').send({ email: uniqueEmail(), password: PASSWORD });

      const res = await agent
        .patch('/api/v1/account')
        .send({ name: '  Ayesha  ', themePreference: 'dark' });
      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject({ name: 'Ayesha', themePreference: 'dark' });
      expect((await agent.get('/api/v1/auth/me')).body.user.themePreference).toBe('dark');

      const cleared = await agent.patch('/api/v1/account').send({ name: '' });
      expect(cleared.body.user.name).toBeNull();
    });

    it('refuses unknown fields, bad values and empty bodies', async () => {
      const agent = request.agent(app);
      await agent.post('/api/v1/auth/register').send({ email: uniqueEmail(), password: PASSWORD });
      expect((await agent.patch('/api/v1/account').send({ plan: 'premium' })).status).toBe(400);
      expect((await agent.patch('/api/v1/account').send({ themePreference: 'blue' })).status).toBe(
        400
      );
      expect((await agent.patch('/api/v1/account').send({})).status).toBe(400);
    });

    it('requires sign-in', async () => {
      expect((await request(app).patch('/api/v1/account').send({ name: 'x' })).status).toBe(401);
    });
  });

  describe('DELETE /account (FR-AUTH-14)', () => {
    it('requires the account email as confirmation, then deletes everything', async () => {
      const email = uniqueEmail();
      const agent = request.agent(app);
      const { user } = (
        await agent.post('/api/v1/auth/register').send({ email, password: PASSWORD })
      ).body;
      await db().query(`INSERT INTO history (user_id, tool) VALUES ($1, 'merge-pdf')`, [user.id]);

      const wrong = await agent.delete('/api/v1/account').send({ confirmEmail: 'x@example.com' });
      expect(wrong.status).toBe(400);
      expect(wrong.body.error.code).toBe('CONFIRMATION_MISMATCH');

      const ok = await agent.delete('/api/v1/account').send({ confirmEmail: email.toUpperCase() });
      expect(ok.status).toBe(204);
      expect((await agent.get('/api/v1/auth/me')).status).toBe(401);

      const { rows } = await db().query(
        `SELECT (SELECT count(*) FROM users WHERE id = $1)::int AS users,
                (SELECT count(*) FROM history WHERE user_id = $1)::int AS tasks`,
        [user.id]
      );
      expect(rows[0]).toEqual({ users: 0, tasks: 0 });
    });

    it('requires sign-in', async () => {
      const res = await request(app).delete('/api/v1/account').send({ confirmEmail: 'a@b.co' });
      expect(res.status).toBe(401);
    });
  });

  describe('security controls', () => {
    it('rejects state-changing requests from other origins (NFR-SEC-03)', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .set('Origin', 'https://evil.example')
        .send({ email: 'a@b.co', password: 'whatever1' });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ORIGIN_NOT_ALLOWED');

      const allowed = await request(app)
        .post('/api/v1/auth/logout')
        .set('Origin', config.clientUrl);
      expect(allowed.status).toBe(204);
    });

    it('rate-limits auth endpoints with 429 and Retry-After (NFR-SEC-06)', async () => {
      const limited = createApp({ config, db: db(), rateLimits: { authPerMinute: 2 } });
      const attempt = () =>
        request(limited).post('/api/v1/auth/login').send({ email: 'a@b.co', password: 'x' });
      await attempt();
      await attempt();
      const third = await attempt();
      expect(third.status).toBe(429);
      expect(third.headers['retry-after']).toBeDefined();
      expect(third.body).toEqual({
        success: false,
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many sign-in attempts. Please wait a minute and try again.',
        },
      });
    });

    it('sends security headers (NFR-SEC-02)', async () => {
      const res = await request(app).get('/api/v1/health');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    });
  });
});
