/**
 * Phase 13 — Google sign-in, password change and sessions (SRS FR-AUTH-12, 13; ASVS V3.3).
 * Google is a stand-in: a key pair made here signs the ID tokens, and the token endpoint is a
 * function, so the real code path (PKCE, state, nonce, signature, audience) runs end to end.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { SignJWT, generateKeyPair, exportJWK, createLocalJWKSet } from 'jose';
import { createApp } from '../src/app.js';
import { createGoogleClient } from '../src/services/googleService.js';
import { createTestDatabase, testDatabaseUrl } from './helpers/testDatabase.mjs';

const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const config = {
  nodeEnv: 'test',
  isProduction: false,
  trustProxy: 0,
  clientUrl: 'http://localhost:3000',
  apiPublicUrl: 'http://localhost:5000',
  jwtSecret: 'j'.repeat(48),
  jwtSecretPrevious: null,
  guestSessionSecret: 'g'.repeat(48),
  google: { clientId: CLIENT_ID, clientSecret: 'test-secret' },
};
const PASSWORD = 'violet-harbour-42';
const cookieNamed = (res, name) =>
  (res.headers['set-cookie'] ?? []).find((cookie) => cookie.startsWith(`${name}=`));

describe.skipIf(!testDatabaseUrl)('accounts: Google sign-in and passwords (Phase 13)', () => {
  let database;
  let app;
  let privateKey;
  let keys;
  /** What the fake Google will put in the next ID token. */
  let nextIdentity;
  const tokenRequests = [];

  const fetchImpl = async (url, init) => {
    const form = new URLSearchParams(init.body);
    tokenRequests.push({ url, form });
    if (!nextIdentity) return new Response('{}', { status: 400 });
    const idToken = await new SignJWT({
      email: nextIdentity.email,
      email_verified: nextIdentity.emailVerified ?? true,
      name: nextIdentity.name,
      nonce: nextIdentity.nonce,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuer(nextIdentity.issuer ?? 'https://accounts.google.com')
      .setAudience(nextIdentity.audience ?? CLIENT_ID)
      .setSubject(nextIdentity.sub)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);
    return Response.json({ id_token: idToken, access_token: 'unused' });
  };

  /** Runs the whole browser round trip and returns the callback response. */
  async function signInWithGoogle(agent, identity, { redirect = '/dashboard', tamper } = {}) {
    const start = await agent.get(
      `/api/v1/auth/google/start?redirect=${encodeURIComponent(redirect)}`
    );
    expect(start.status).toBe(303);
    const location = new URL(start.headers.location);
    const state = location.searchParams.get('state');
    nextIdentity = { ...identity, nonce: identity.nonce ?? location.searchParams.get('nonce') };
    return agent.get(
      `/api/v1/auth/google/callback?code=abc123&state=${tamper === 'state' ? 'x' + state : state}`
    );
  }

  beforeAll(async () => {
    database = await createTestDatabase();
    const pair = await generateKeyPair('RS256');
    privateKey = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test-key', alg: 'RS256' };
    keys = createLocalJWKSet({ keys: [jwk] });
    const googleClient = createGoogleClient(config.google, {
      redirectUri: `${config.apiPublicUrl}/api/v1/auth/google/callback`,
      fetchImpl,
      keys,
    });
    app = createApp({
      config,
      db: database.pool,
      googleClient,
      rateLimits: { authPerMinute: 10_000, globalPerMinute: 10_000 },
    });
  }, 60000);
  afterAll(() => database?.destroy());

  it('tells the website which sign-in methods are on', async () => {
    const res = await request(app).get('/api/v1/auth/providers');
    expect(res.body.providers).toEqual({ password: true, google: true });
    const plain = createApp({ config: { ...config, google: null }, db: database.pool });
    expect((await request(plain).get('/api/v1/auth/providers')).body.providers.google).toBe(false);
    const off = await request(plain).get('/api/v1/auth/google/start');
    expect(off.headers.location).toBe('http://localhost:3000/login?error=google_unavailable');
  });

  it('sends the browser to Google with PKCE, state and nonce', async () => {
    const res = await request(app).get('/api/v1/auth/google/start?redirect=/tools/merge-pdf');
    const url = new URL(res.headers.location);
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: CLIENT_ID,
      redirect_uri: 'http://localhost:5000/api/v1/auth/google/callback',
      response_type: 'code',
      scope: 'openid email profile',
      code_challenge_method: 'S256',
    });
    expect(url.searchParams.get('state')).toHaveLength(43);
    const flow = cookieNamed(res, 'oc_google_flow');
    expect(flow).toMatch(/HttpOnly/);
    expect(flow).toMatch(/Path=\/api\/v1\/auth\/google/);
    expect(flow).not.toContain(url.searchParams.get('state')); // signed, not readable state
  });

  it('creates an account for a new Google user and returns to the page they came from', async () => {
    const agent = request.agent(app);
    const res = await signInWithGoogle(
      agent,
      { sub: 'g-new-1', email: 'New.Person@Gmail.com', name: 'New Person' },
      { redirect: '/tools/merge-pdf' }
    );
    expect(res.status).toBe(303);
    expect(res.headers.location).toBe('http://localhost:3000/tools/merge-pdf');
    expect(cookieNamed(res, 'oc_auth')).toBeTruthy();

    const { form } = tokenRequests.at(-1);
    expect(form.get('grant_type')).toBe('authorization_code');
    expect(form.get('code_verifier')).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const me = await agent.get('/api/v1/auth/me');
    expect(me.body.user).toMatchObject({
      email: 'new.person@gmail.com',
      name: 'New Person',
      signInMethods: { password: false, google: true },
    });
    // No password: password sign-in fails with the usual generic message.
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'new.person@gmail.com', password: PASSWORD });
    expect(login.status).toBe(401);
  });

  it('never redirects to another site', async () => {
    const agent = request.agent(app);
    const res = await signInWithGoogle(
      agent,
      { sub: 'g-redirect', email: 'redirect@gmail.com' },
      { redirect: '//evil.example/steal' }
    );
    expect(res.headers.location).toBe('http://localhost:3000/');
  });

  it('refuses a wrong state, a wrong audience, a wrong nonce and unverified emails', async () => {
    const cases = [
      [{ sub: 'g-bad-1', email: 'a@gmail.com' }, { tamper: 'state' }],
      [{ sub: 'g-bad-2', email: 'b@gmail.com', audience: 'someone-else' }, {}],
      [{ sub: 'g-bad-3', email: 'c@gmail.com', nonce: 'replayed' }, {}],
      [{ sub: 'g-bad-4', email: 'd@gmail.com', emailVerified: false }, {}],
      [{ sub: 'g-bad-5', email: 'e@gmail.com', issuer: 'https://evil.example' }, {}],
    ];
    for (const [identity, options] of cases) {
      const res = await signInWithGoogle(request.agent(app), identity, options);
      expect(res.headers.location).toBe('http://localhost:3000/login?error=google');
      expect(cookieNamed(res, 'oc_auth')).toBeUndefined();
    }
    const callbackWithoutStart = await request(app).get(
      '/api/v1/auth/google/callback?code=abc&state=abc'
    );
    expect(callbackWithoutStart.headers.location).toBe('http://localhost:3000/login?error=google');
  });

  it('takes over an unproven password account with the same email (pre-hijacking)', async () => {
    const squatter = request.agent(app);
    await squatter
      .post('/api/v1/auth/register')
      .send({ email: 'victim@gmail.com', password: PASSWORD });
    expect((await squatter.get('/api/v1/auth/me')).status).toBe(200);

    const owner = request.agent(app);
    await signInWithGoogle(owner, { sub: 'g-victim', email: 'victim@gmail.com' });
    expect((await owner.get('/api/v1/auth/me')).body.user.signInMethods).toEqual({
      password: false,
      google: true,
    });
    // The earlier session and the earlier password no longer work.
    expect((await squatter.get('/api/v1/auth/me')).status).toBe(401);
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'victim@gmail.com', password: PASSWORD });
    expect(login.status).toBe(401);
  });

  it('changes the password, keeps this session and ends the others', async () => {
    const email = `pw${Date.now()}@example.com`;
    const laptop = request.agent(app);
    await laptop.post('/api/v1/auth/register').send({ email, password: PASSWORD });
    const phone = request.agent(app);
    await phone.post('/api/v1/auth/login').send({ email, password: PASSWORD });

    const wrong = await laptop
      .post('/api/v1/account/password')
      .send({ currentPassword: 'not-it-at-all', newPassword: 'amber-lantern-77' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('INVALID_CURRENT_PASSWORD');

    const weak = await laptop
      .post('/api/v1/account/password')
      .send({ currentPassword: PASSWORD, newPassword: 'password' });
    expect(weak.status).toBe(400);

    const ok = await laptop
      .post('/api/v1/account/password')
      .send({ currentPassword: PASSWORD, newPassword: 'amber-lantern-77' });
    expect(ok.status).toBe(200);
    expect((await laptop.get('/api/v1/auth/me')).status).toBe(200);
    expect((await phone.get('/api/v1/auth/me')).status).toBe(401);
    expect(
      (await request(app).post('/api/v1/auth/login').send({ email, password: 'amber-lantern-77' }))
        .status
    ).toBe(200);
  });

  it('signs out on every device at once', async () => {
    const email = `all${Date.now()}@example.com`;
    const laptop = request.agent(app);
    await laptop.post('/api/v1/auth/register').send({ email, password: PASSWORD });
    const phone = request.agent(app);
    await phone.post('/api/v1/auth/login').send({ email, password: PASSWORD });
    expect((await laptop.post('/api/v1/auth/logout-all')).status).toBe(204);
    expect((await laptop.get('/api/v1/auth/me')).status).toBe(401);
    expect((await phone.get('/api/v1/auth/me')).status).toBe(401);
    // Signing in again works.
    const again = request.agent(app);
    await again.post('/api/v1/auth/login').send({ email, password: PASSWORD });
    expect((await again.get('/api/v1/auth/me')).status).toBe(200);
  });

  it('lets a Google-only account set its first password without a current one', async () => {
    const agent = request.agent(app);
    await signInWithGoogle(agent, { sub: 'g-setpw', email: 'setpw@gmail.com' });
    const res = await agent
      .post('/api/v1/account/password')
      .send({ newPassword: 'amber-lantern-77' });
    expect(res.status).toBe(200);
    expect(res.body.user.signInMethods).toEqual({ password: true, google: true });
  });
});
