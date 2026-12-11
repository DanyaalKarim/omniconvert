import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

async function loadRoute(env: Record<string, string>) {
  vi.resetModules();
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  return import('../src/app/api/v1/[...path]/route');
}
const ctx = (path: string[]) => ({ params: Promise.resolve({ path }) });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('website → API proxy', () => {
  it('answers 404 when no API target is set', async () => {
    const route = await loadRoute({ API_PROXY_TARGET: '' });
    const res = await route.GET(new NextRequest('http://web/api/v1/health'), ctx(['health']));
    expect(res.status).toBe(404);
  });

  it('forwards method, query, body and the visitor address; passes every cookie back', async () => {
    const upstream = new Headers({
      'content-type': 'application/json',
      'content-encoding': 'gzip',
    });
    upstream.append('set-cookie', 'oc_session=a; Path=/; HttpOnly');
    upstream.append('set-cookie', 'oc_guest=b; Path=/; HttpOnly');
    const fetchMock = vi.fn(
      async () => new Response('{"ok":true}', { status: 201, headers: upstream })
    );
    vi.stubGlobal('fetch', fetchMock);
    const route = await loadRoute({
      API_PROXY_TARGET: 'https://api.example/api/v1/',
      WEB_PROXY_KEY: 'secret-key',
    });
    const req = new NextRequest('http://web/api/v1/files?x=1', {
      method: 'POST',
      body: 'payload',
      headers: {
        origin: 'https://web',
        cookie: 'oc_guest=b',
        'x-forwarded-for': '6.6.6.6, 203.0.113.9',
        'x-omniconvert-client-ip': '1.2.3.4',
      },
    });
    const res = await route.POST(req, ctx(['files']));

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.example/api/v1/files?x=1');
    expect(init.method).toBe('POST');
    expect(init.redirect).toBe('manual');
    const sent = new Headers(init.headers);
    expect(sent.get('origin')).toBe('https://web');
    expect(sent.get('cookie')).toBe('oc_guest=b');
    // The right-most address (added by the trusted edge), never one the visitor sent.
    expect(sent.get('x-omniconvert-client-ip')).toBe('203.0.113.9');
    expect(sent.get('x-omniconvert-proxy-key')).toBe('secret-key');
    expect(sent.has('host')).toBe(false);

    expect(res.status).toBe(201);
    expect(res.headers.getSetCookie()).toHaveLength(2);
    expect(res.headers.has('content-encoding')).toBe(false);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('keeps redirects (Google sign-in) and explains an unreachable API', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(null, {
            status: 302,
            headers: { location: 'https://accounts.google.com/x' },
          })
      )
    );
    let route = await loadRoute({ API_PROXY_TARGET: 'https://api.example/api/v1' });
    const redirect = await route.GET(
      new NextRequest('http://web/api/v1/auth/google/start'),
      ctx(['auth', 'google', 'start'])
    );
    expect(redirect.status).toBe(302);
    expect(redirect.headers.get('location')).toBe('https://accounts.google.com/x');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('fetch failed')))
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    route = await loadRoute({ API_PROXY_TARGET: 'https://api.example/api/v1' });
    const down = await route.GET(new NextRequest('http://web/api/v1/health'), ctx(['health']));
    expect(down.status).toBe(503);
    expect(down.headers.get('retry-after')).toBe('10');
  });
});
