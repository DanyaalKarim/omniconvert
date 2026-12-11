/**
 * server/src/utils/errorTracking.js
 * Error tracking with Sentry (SRS NFR-OBS-03), for the API and the worker. Off unless SENTRY_DSN
 * is set. Before anything leaves the server it is scrubbed (NFR-PRV): no cookies, headers,
 * request bodies or query strings, no email or IP addresses, no share tokens; the user is
 * reduced to their ID. Only unexpected (5xx) errors are reported, never user mistakes.
 */

let sentry = null;

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const SHARE_TOKEN = /(\/shares?\/)[A-Za-z0-9_-]{22}/g;
const SECRET_PARAM = /([?&](?:code|state|token|password)=)[^&#\s]*/gi;

function scrubText(value) {
  if (typeof value !== 'string') return value;
  return value
    .replace(EMAIL, '[email]')
    .replace(SHARE_TOKEN, '$1[token]')
    .replace(SECRET_PARAM, '$1[removed]');
}

/** Removes everything personal from a Sentry event. Exported for tests. */
function scrubEvent(event) {
  if (event.request) {
    event.request = {
      method: event.request.method,
      url: scrubText(event.request.url?.split('?')[0]),
    };
  }
  if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
  delete event.breadcrumbs;
  delete event.extra;
  if (event.message) event.message = scrubText(event.message);
  for (const exception of event.exception?.values ?? []) {
    exception.value = scrubText(exception.value);
  }
  if (event.transaction) event.transaction = scrubText(event.transaction);
  return event;
}

/**
 * @param {{ dsn: string|null, environment: string, service: 'api'|'worker', release?: string }} options
 */
function initErrorTracking({ dsn, environment, service, release }) {
  if (!dsn || sentry) return Boolean(sentry);
  sentry = require('@sentry/node');
  sentry.init({
    dsn,
    environment,
    release,
    serverName: service, // not the machine's host name
    sendDefaultPii: false,
    tracesSampleRate: 0,
    maxBreadcrumbs: 0,
    beforeSend: scrubEvent,
    initialScope: { tags: { service } },
  });
  return true;
}

/** Reports an unexpected error with a few safe tags (IDs only). */
function captureError(err, { userId, taskId, route } = {}) {
  if (!sentry) return;
  sentry.withScope((scope) => {
    if (userId) scope.setUser({ id: userId });
    if (taskId) scope.setTag('taskId', taskId);
    if (route) scope.setTag('route', scrubText(route));
    sentry.captureException(err);
  });
}

async function flushErrorTracking(timeoutMs = 2000) {
  if (sentry) await sentry.flush(timeoutMs);
}

module.exports = { initErrorTracking, captureError, flushErrorTracking, scrubEvent, scrubText };
