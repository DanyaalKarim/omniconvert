import { describe, it, expect } from 'vitest';
import crypto from 'crypto';
import express from 'express';
import request from 'supertest';
import { createRateLimiters, KEY_PREFIX } from '../src/middleware/rateLimits.js';

/** Enough of Redis for rate-limit-redis: SCRIPT LOAD, EVALSHA (increment / get), DECR, DEL. */
function createFakeRedis() {
  const scripts = new Map();
  const counters = new Map();
  return {
    counters,
    async call(command, ...args) {
      if (command === 'SCRIPT' && args[0] === 'LOAD') {
        const sha = crypto.createHash('sha1').update(args[1]).digest('hex');
        scripts.set(sha, args[1]);
        return sha;
      }
      if (command === 'EVALSHA') {
        const [sha, , key, windowMs] = args;
        const script = scripts.get(sha);
        if (!script) throw new Error('NOSCRIPT No matching script');
        const now = Date.now();
        let entry = counters.get(key);
        if (!entry || entry.expiresAt <= now) {
          if (!script.includes('INCR')) return [0, -2];
          entry = { hits: 0, expiresAt: now + Number(windowMs) };
          counters.set(key, entry);
        }
        if (script.includes('INCR')) entry.hits += 1;
        return [entry.hits, entry.expiresAt - now];
      }
      if (command === 'DECR') counters.get(args[0]).hits -= 1;
      if (command === 'DEL') counters.delete(args[0]);
      return 1;
    },
  };
}

/** One API instance: just the sign-in route behind the auth limiter. */
function instance(redis) {
  const app = express();
  const limiters = createRateLimiters({ authPerMinute: 3 }, { redis });
  app.post('/login', limiters.auth, (_req, res) => res.json({ ok: true }));
  app.use((err, _req, res, _next) => res.status(err.status).json({ code: err.code }));
  return app;
}

describe('rate limits shared through Redis (Phase 10, NFR-SEC-06)', () => {
  it('counts sign-in attempts across API instances', async () => {
    const redis = createFakeRedis();
    const [a, b] = [instance(redis), instance(redis)];
    expect((await request(a).post('/login')).status).toBe(200);
    expect((await request(b).post('/login')).status).toBe(200);
    expect((await request(a).post('/login')).status).toBe(200);
    const fourth = await request(b).post('/login');
    expect(fourth.status).toBe(429);
    expect(fourth.body.code).toBe('RATE_LIMITED');
    expect([...redis.counters.keys()].every((key) => key.startsWith(`${KEY_PREFIX}auth:`))).toBe(
      true
    );
  });

  it('lets requests through when Redis cannot be reached', async () => {
    const broken = {
      call: async () => {
        throw new Error('connect ECONNREFUSED');
      },
    };
    const app = instance(broken);
    for (let i = 0; i < 5; i += 1) {
      expect((await request(app).post('/login')).status).toBe(200);
    }
  });

  it('keeps counting in memory without Redis', async () => {
    const app = instance(undefined);
    for (let i = 0; i < 3; i += 1) expect((await request(app).post('/login')).status).toBe(200);
    expect((await request(app).post('/login')).status).toBe(429);
  });
});
