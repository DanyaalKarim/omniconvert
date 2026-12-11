/**
 * Phase 15 — error reports carry no personal data (SRS NFR-OBS-03, NFR-PRV).
 */
import { describe, it, expect } from 'vitest';
import { scrubEvent, scrubText, initErrorTracking } from '../src/utils/errorTracking.js';

describe('error tracking scrubbing', () => {
  it('removes cookies, headers, bodies, query strings, emails and share tokens', () => {
    const event = scrubEvent({
      message: 'Could not email ayesha@example.com',
      request: {
        method: 'GET',
        url: 'https://api.omniconvert.app/api/v1/shares/AbCdEfGhIjKlMnOpQrStUv/download?code=secret',
        headers: { cookie: 'oc_auth=token', authorization: 'Bearer x' },
        cookies: { oc_auth: 'token' },
        data: { password: 'hunter2' },
        query_string: 'code=secret',
      },
      user: { id: 'u1', email: 'ayesha@example.com', ip_address: '1.2.3.4' },
      breadcrumbs: [{ message: 'GET /api/v1/files' }],
      extra: { fileName: 'salary.pdf' },
      exception: { values: [{ type: 'Error', value: 'failed for bob@example.org?token=abc' }] },
    });
    expect(event.request).toEqual({
      method: 'GET',
      url: 'https://api.omniconvert.app/api/v1/shares/[token]/download',
    });
    expect(event.user).toEqual({ id: 'u1' });
    expect(event.breadcrumbs).toBeUndefined();
    expect(event.extra).toBeUndefined();
    expect(event.message).toBe('Could not email [email]');
    expect(event.exception.values[0].value).toBe('failed for [email]?token=[removed]');
    expect(JSON.stringify(event)).not.toMatch(/hunter2|oc_auth|salary|1\.2\.3\.4|secret/);
  });

  it('is off without a DSN', () => {
    expect(initErrorTracking({ dsn: null, environment: 'test', service: 'api' })).toBe(false);
    expect(scrubText(undefined)).toBeUndefined();
  });
});
