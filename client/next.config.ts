import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV !== 'production';
// The API address may be relative ("/api/v1") when the website proxies it (app/api/v1); then the
// page only ever talks to itself.
const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5000/api/v1';
const apiOrigin = /^https?:\/\//.test(apiUrl) ? new URL(apiUrl).origin : '';
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? '';
// Error reports go straight to Sentry's ingest host when a DSN is set (NFR-OBS-03).
const sentryOrigin = process.env.NEXT_PUBLIC_SENTRY_DSN
  ? new URL(process.env.NEXT_PUBLIC_SENTRY_DSN).origin
  : '';
// Cloud import (Phase 18): Google Drive and Dropbox are allowed only when their keys are set.
const drive = Boolean(
  process.env.NEXT_PUBLIC_GOOGLE_PICKER_API_KEY && process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
);
const dropbox = Boolean(process.env.NEXT_PUBLIC_DROPBOX_APP_KEY);
const cloud = {
  script: [
    ...(drive ? ['https://apis.google.com', 'https://accounts.google.com'] : []),
    ...(dropbox ? ['https://www.dropbox.com'] : []),
  ],
  connect: [
    ...(drive ? ['https://www.googleapis.com', 'https://content.googleapis.com'] : []),
    ...(dropbox ? ['https://*.dropboxusercontent.com', 'https://www.dropbox.com'] : []),
  ],
  frame: [
    ...(drive
      ? ['https://docs.google.com', 'https://accounts.google.com', 'https://content.googleapis.com']
      : []),
    ...(dropbox ? ['https://www.dropbox.com'] : []),
  ],
};
const extra = (list: string[]) => (list.length ? ` ${list.join(' ')}` : '');

// Deployed behind https (the site or API address tells us): upgrade stray http requests, pin https.
const httpsOnly = siteUrl.startsWith('https:') || apiOrigin.startsWith('https:');

/**
 * Content Security Policy (SRS NFR-SEC-02). Next.js streams its page data in inline scripts and
 * the theme is applied by a small inline script before paint, so scripts allow 'unsafe-inline'
 * (nonces would force every page to render per request). The rest is locked down: the page may
 * only talk to itself and the API, load nothing from other sites, and never be framed.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}${extra(cloud.script)}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  `connect-src 'self'${apiOrigin ? ` ${apiOrigin}` : ''}${sentryOrigin ? ` ${sentryOrigin}` : ''}${extra(cloud.connect)}${isDev ? ' ws: wss:' : ''}`,
  ...(cloud.frame.length ? [`frame-src${extra(cloud.frame)}`] : []),
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  `form-action 'self'${apiOrigin ? ` ${apiOrigin}` : ''}`,
  "frame-ancestors 'none'",
  ...(httpsOnly ? ['upgrade-insecure-requests'] : []),
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  ...(httpsOnly
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]
    : []),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Low-memory machines: NEXT_BUILD_CPUS=2 limits parallel page generation during `next build`.
  ...(process.env.NEXT_BUILD_CPUS
    ? { experimental: { cpus: Number(process.env.NEXT_BUILD_CPUS) } }
    : {}),
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      // Share pages carry their key in the address (FR-SHR-02): no referrers, no indexing.
      {
        source: '/s/:token',
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
