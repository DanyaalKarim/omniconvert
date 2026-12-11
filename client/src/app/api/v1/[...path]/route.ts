/**
 * Same-address API proxy (deployment without a custom domain).
 *
 * Free hosting gives the website and the API two different *.onrender.com addresses. Browsers
 * treat those as unrelated sites, so sign-in and guest cookies set by the API would be refused.
 * When API_PROXY_TARGET is set, the browser talks only to the website: every /api/v1/* request is
 * streamed to the API unchanged (bodies, cookies, redirects and downloads included), and cookies
 * become the website's own. The visitor's address travels in a header the API trusts only with the
 * shared WEB_PROXY_KEY. Without API_PROXY_TARGET this route answers 404 and the browser calls the
 * API directly (NEXT_PUBLIC_API_URL), as in local development.
 */
import type { NextRequest } from 'next/server';

const TARGET = (process.env.API_PROXY_TARGET ?? '').replace(/\/+$/, '');
const PROXY_KEY = process.env.WEB_PROXY_KEY ?? '';
// Proxies in front of this website that append to X-Forwarded-For (Render: 1).
const HOPS = Math.max(1, Number.parseInt(process.env.WEB_TRUSTED_PROXY_HOPS ?? '1', 10) || 1);

// Hop-by-hop headers, and encodings fetch() undoes on its own.
const DROP_REQUEST = new Set([
  'host',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
  'accept-encoding',
  'x-omniconvert-proxy-key',
  'x-omniconvert-client-ip',
]);
const DROP_RESPONSE = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'content-encoding',
  'content-length',
  'set-cookie',
]);

/** The address the nearest trusted proxy saw (entries further left can be made up by anyone). */
function clientAddress(request: NextRequest): string {
  const chain = (request.headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  return chain.length ? chain[Math.max(0, chain.length - HOPS)] : '';
}

async function forward(request: NextRequest, path: string[]): Promise<Response> {
  if (!TARGET) {
    return Response.json(
      { success: false, error: { code: 'NOT_FOUND', message: 'Not found.' } },
      { status: 404 }
    );
  }
  const url = `${TARGET}/${path.map(encodeURIComponent).join('/')}${request.nextUrl.search}`;

  const headers = new Headers();
  request.headers.forEach((value, name) => {
    if (!DROP_REQUEST.has(name)) headers.set(name, value);
  });
  const ip = clientAddress(request);
  if (PROXY_KEY && ip) {
    headers.set('x-omniconvert-proxy-key', PROXY_KEY);
    headers.set('x-omniconvert-client-ip', ip);
  }

  const hasBody = !['GET', 'HEAD'].includes(request.method);
  let upstream: Response;
  try {
    upstream = await fetch(url, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      redirect: 'manual',
      cache: 'no-store',
      signal: request.signal,
      // Uploads are streamed through, never held in memory.
      ...(hasBody ? { duplex: 'half' } : {}),
    } as RequestInit);
  } catch (error) {
    // Address and reason only: no bodies, cookies or file names in logs.
    const reason = error instanceof Error ? (error.cause ?? error).toString() : String(error);
    console.error(`API proxy: ${request.method} /${path[0] ?? ''} failed: ${reason}`);
    return Response.json(
      {
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'OmniConvert is waking up. Please try again in a moment.',
        },
      },
      { status: 503, headers: { 'Retry-After': '10' } }
    );
  }

  const out = new Headers();
  upstream.headers.forEach((value, name) => {
    if (!DROP_RESPONSE.has(name)) out.set(name, value);
  });
  for (const cookie of upstream.headers.getSetCookie()) out.append('set-cookie', cookie);
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: out,
  });
}

type Context = { params: Promise<{ path: string[] }> };

async function handle(request: NextRequest, { params }: Context) {
  return forward(request, (await params).path);
}

export {
  handle as GET,
  handle as HEAD,
  handle as POST,
  handle as PUT,
  handle as PATCH,
  handle as DELETE,
  handle as OPTIONS,
};
