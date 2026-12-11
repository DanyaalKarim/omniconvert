/**
 * worker/src/engines/externalApi.js
 * One JSON request to an outside service (AI, translation) with a time limit, one retry when
 * the service is busy, and plain-language errors. Keys travel in headers, never in URLs, and are
 * never logged or shown.
 */

const { ProcessingError } = require('../errors');

const TIMEOUT_MS = 90_000;
const RETRY_DELAY_MS = 3000;

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });
}

/**
 * @param {{ url: string, headers: Record<string,string>, body: unknown, signal?: AbortSignal,
 *   fetchImpl?: typeof fetch, service: string, code: string, retryDelayMs?: number }} request
 *   `code` is the error code for "not available" (e.g. AI_UNAVAILABLE).
 */
async function postJson({
  url,
  headers,
  body,
  signal,
  fetchImpl = fetch,
  service,
  code,
  retryDelayMs = RETRY_DELAY_MS,
}) {
  for (let attempt = 0; ; attempt += 1) {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    let response;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch (err) {
      if (signal?.aborted) throw signal.reason;
      if (attempt === 0) {
        await sleep(retryDelayMs, signal);
        continue;
      }
      throw new ProcessingError(
        code,
        `${service} could not be reached${err?.name === 'TimeoutError' ? ' in time' : ''}. Please try again in a few minutes.`
      );
    }
    if (response.ok) {
      try {
        return await response.json();
      } catch {
        throw new ProcessingError(code, `${service} sent an answer that could not be read.`);
      }
    }
    const busy = response.status === 429 || response.status >= 500;
    if (busy && attempt === 0) {
      await sleep(retryDelayMs, signal);
      continue;
    }
    if (response.status === 401 || response.status === 403) {
      throw new ProcessingError(
        code,
        `${service} is not set up correctly on this server. Please try again later.`
      );
    }
    throw new ProcessingError(
      code,
      busy
        ? `${service} is busy right now. Please try again in a few minutes.`
        : `${service} could not handle this document.`
    );
  }
}

module.exports = { postJson };
