import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

const config = { clientUrl: 'http://localhost:5173' };

describe('GET /api/v1/health (FR-SYS-01)', () => {
  it('returns 200 with success: true when the database is reachable', async () => {
    const app = createApp({ config, checks: { checkDatabase: async () => {} } });
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      message: 'OmniConvert API is running',
      database: 'connected',
      storage: 'not_configured',
      queue: 'not_configured',
    });
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('returns 503 with success: false and hides the failure detail', async () => {
    const app = createApp({
      config,
      checks: {
        checkDatabase: async () => {
          throw new Error('password authentication failed for user "secret"');
        },
      },
    });
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.database).toBe('unavailable');
    expect(JSON.stringify(res.body)).not.toContain('secret');
  });

  it('no longer serves the old unversioned path (CR-04)', async () => {
    const app = createApp({ config, checks: { checkDatabase: async () => {} } });
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Route not found: GET /api/health' },
    });
  });
});
