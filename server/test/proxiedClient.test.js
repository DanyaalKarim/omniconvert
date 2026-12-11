import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createProxiedClient } from '../src/middleware/proxiedClient.js';

function appWith(webProxyKey) {
  const app = express();
  app.use(createProxiedClient({ webProxyKey }));
  app.get('/ip', (req, res) => res.json({ ip: req.ip, proxied: Boolean(req.viaWebProxy) }));
  return app;
}

describe('website proxy client address', () => {
  const key = 'k'.repeat(48);

  it('uses the forwarded address only with the shared key', async () => {
    const res = await request(appWith(key))
      .get('/ip')
      .set('X-OmniConvert-Proxy-Key', key)
      .set('X-OmniConvert-Client-IP', '203.0.113.7');
    expect(res.body).toEqual({ ip: '203.0.113.7', proxied: true });
  });

  it('ignores the address with a wrong key, without a key or with no key configured', async () => {
    for (const [app, sent] of [
      [appWith(key), 'wrong'],
      [appWith(key), undefined],
      [appWith(null), key],
    ]) {
      const req = request(app).get('/ip').set('X-OmniConvert-Client-IP', '203.0.113.7');
      if (sent) req.set('X-OmniConvert-Proxy-Key', sent);
      const res = await req;
      expect(res.body.ip).not.toBe('203.0.113.7');
      expect(res.body.proxied).toBe(false);
    }
  });

  it('ignores a value that is not an IP address', async () => {
    const res = await request(appWith(key))
      .get('/ip')
      .set('X-OmniConvert-Proxy-Key', key)
      .set('X-OmniConvert-Client-IP', 'not-an-ip');
    expect(res.body.ip).not.toBe('not-an-ip');
  });
});
