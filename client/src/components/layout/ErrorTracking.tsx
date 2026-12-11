'use client';
/**
 * Browser error tracking (SRS NFR-OBS-03). Loads Sentry only when NEXT_PUBLIC_SENTRY_DSN is
 * set, after the page is interactive. What it sends is scrubbed like the API's reports: no
 * file names, emails, share tokens, query strings, breadcrumbs or replays.
 */
import { useEffect } from 'react';

const DSN = process.env.NEXT_PUBLIC_SENTRY_DSN;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const SHARE_PATH = /\/s\/[A-Za-z0-9_-]{22}/g;

export function scrubText(value: string | undefined) {
  return value?.replace(EMAIL, '[email]').replace(SHARE_PATH, '/s/[token]').split('?')[0];
}

export function ErrorTracking() {
  useEffect(() => {
    if (!DSN) return;
    let cancelled = false;
    void import('@sentry/browser').then((Sentry) => {
      if (cancelled) return;
      Sentry.init({
        dsn: DSN,
        environment: process.env.NODE_ENV,
        tracesSampleRate: 0,
        maxBreadcrumbs: 0,
        integrations: [],
        beforeSend(event) {
          if (event.request) event.request = { url: scrubText(event.request.url) };
          delete event.user;
          delete event.extra;
          for (const exception of event.exception?.values ?? []) {
            exception.value = scrubText(exception.value);
          }
          if (event.message) event.message = scrubText(event.message);
          return event;
        },
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return null;
}
