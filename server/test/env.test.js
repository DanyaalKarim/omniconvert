import { describe, it, expect } from 'vitest';
import { loadConfig, ConfigurationError } from '../src/config/env.js';

const base = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  JWT_SECRET: 'x'.repeat(32),
  GUEST_SESSION_SECRET: 'y'.repeat(32),
  CLIENT_URL: 'http://localhost:5173',
};

describe('loadConfig (FR-SYS-03 / FR-SYS-04)', () => {
  it('accepts a complete development environment', () => {
    const config = loadConfig(base);
    expect(config.port).toBe(3000);
    expect(config.notYetConfigured).toContain('REDIS_URL');
  });

  it('names missing variables without printing values', () => {
    const { JWT_SECRET: _omit, ...env } = base;
    expect(() => loadConfig(env)).toThrow(ConfigurationError);
    expect(() => loadConfig(env)).toThrow(/JWT_SECRET/);
  });

  it('rejects short secrets', () => {
    expect(() => loadConfig({ ...base, JWT_SECRET: 'short' })).toThrow(/at least 32/);
  });

  it('requires CLIENT_URL to be a URL, and https in production', () => {
    expect(() => loadConfig({ ...base, CLIENT_URL: 'localhost:3000' })).toThrow(/full URL/);
    const production = {
      ...base,
      NODE_ENV: 'production',
      STORAGE_ENDPOINT: 'https://s3.example.com',
      STORAGE_BUCKET: 'b',
      STORAGE_ACCESS_KEY_ID: 'k',
      STORAGE_SECRET_ACCESS_KEY: 's',
      REDIS_URL: 'rediss://example.com:6379',
      GOTENBERG_URL: 'http://gotenberg:3000',
      TASK_SECRET_KEY: 'z'.repeat(32),
    };
    expect(() => loadConfig(production)).toThrow(/https:\/\/ in production/);
    expect(loadConfig({ ...production, CLIENT_URL: 'https://omniconvert.app' }).isProduction).toBe(
      true
    );
  });

  it("requires storage, Redis and the task secret key in production (Gotenberg is the worker's)", () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).toThrow(
      /STORAGE_ENDPOINT.*REDIS_URL.*TASK_SECRET_KEY/
    );
  });

  it('refuses a task secret key that repeats another secret', () => {
    expect(() => loadConfig({ ...base, TASK_SECRET_KEY: base.JWT_SECRET })).toThrow(
      /TASK_SECRET_KEY must be different/
    );
  });
});
