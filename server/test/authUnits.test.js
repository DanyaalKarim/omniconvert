import { describe, it, expect } from 'vitest';
import jwt from 'jsonwebtoken';
import { signAccessToken, verifyAccessToken } from '../src/services/tokenService.js';
import { signGuestId, verifyGuestCookie, hashIp } from '../src/services/guestService.js';
import { loadConfig } from '../src/config/env.js';

const secretA = 'a'.repeat(40);
const secretB = 'b'.repeat(40);
const userId = '6f1c1e2a-1d2b-4c3d-8e4f-5a6b7c8d9e0f';

describe('access tokens (FR-AUTH-05, NFR-SEC-04)', () => {
  it('round-trips the user ID as sub with a 7-day expiry', () => {
    const token = signAccessToken(userId, { jwtSecret: secretA });
    const payload = jwt.decode(token);
    expect(payload.sub).toBe(userId);
    expect(payload.exp - payload.iat).toBe(7 * 24 * 60 * 60);
    expect(verifyAccessToken(token, { jwtSecret: secretA })).toBe(userId);
  });

  it('keeps tokens from the previous secret valid during rotation', () => {
    const old = signAccessToken(userId, { jwtSecret: secretA });
    expect(verifyAccessToken(old, { jwtSecret: secretB, jwtSecretPrevious: secretA })).toBe(userId);
    expect(verifyAccessToken(old, { jwtSecret: secretB })).toBeNull();
  });

  it('rejects unsigned, tampered, expired and malformed tokens', () => {
    const config = { jwtSecret: secretA };
    const token = signAccessToken(userId, config);
    const [header, , signature] = token.split('.');
    const forgedBody = Buffer.from(JSON.stringify({ sub: 'someone-else' })).toString('base64url');
    const unsigned = jwt.sign({ sub: userId }, null, { algorithm: 'none' });
    const expired = jwt.sign({}, secretA, {
      algorithm: 'HS256',
      subject: userId,
      expiresIn: -10,
      keyid: jwt.decode(token, { complete: true }).header.kid,
    });

    expect(verifyAccessToken(`${header}.${forgedBody}.${signature}`, config)).toBeNull();
    expect(verifyAccessToken(unsigned, config)).toBeNull();
    expect(verifyAccessToken(expired, config)).toBeNull();
    expect(verifyAccessToken('not-a-token', config)).toBeNull();
    expect(verifyAccessToken(undefined, config)).toBeNull();
  });
});

describe('guest cookie signing (FR-GST-02)', () => {
  const id = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

  it('accepts its own signature only', () => {
    const value = signGuestId(id, secretA);
    expect(verifyGuestCookie(value, secretA)).toBe(id);
    expect(verifyGuestCookie(value, secretB)).toBeNull();
    expect(verifyGuestCookie(`${id}.x${value.split('.')[1].slice(1)}`, secretA)).toBeNull();
    expect(verifyGuestCookie(id, secretA)).toBeNull();
    expect(verifyGuestCookie(`not-a-uuid.${value.split('.')[1]}`, secretA)).toBeNull();
  });

  it('stores a keyed hash of the IP, never the IP', () => {
    const hash = hashIp('203.0.113.7', secretA);
    expect(hash).not.toContain('203.0.113.7');
    expect(hash).toBe(hashIp('203.0.113.7', secretA));
    expect(hash).not.toBe(hashIp('203.0.113.7', secretB));
  });
});

describe('auth configuration', () => {
  const base = {
    DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
    JWT_SECRET: secretA,
    GUEST_SESSION_SECRET: secretB,
    CLIENT_URL: 'http://localhost:5173',
  };

  it('requires different JWT and guest secrets', () => {
    expect(() => loadConfig({ ...base, GUEST_SESSION_SECRET: secretA })).toThrow(/different/);
  });

  it('reads TRUST_PROXY as a hop count', () => {
    expect(loadConfig(base).trustProxy).toBe(0);
    expect(loadConfig({ ...base, TRUST_PROXY: '1' }).trustProxy).toBe(1);
    expect(() => loadConfig({ ...base, TRUST_PROXY: 'yes' })).toThrow(/TRUST_PROXY/);
  });
});
