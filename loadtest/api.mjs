/**
 * loadtest/api.mjs — API latency under load (SRS NFR-PERF-03: non-processing endpoints
 * ≤ 300 ms p95). Uses autocannon.
 *
 *   npm run loadtest:api                         in-process API with stand-in services
 *   npm run loadtest:api -- https://api.example  a running API (staging), read-only routes
 *
 * Reports p97.5 latency, which is stricter than the p95 target, so a pass here is a pass there.
 * Exit code 1 when any route misses the budget. Never point it at production during the day:
 * the rate limits will answer 429, and that is the API protecting itself, not a failure.
 */
import { createRequire } from 'node:module';
import autocannon from 'autocannon';

const require = createRequire(import.meta.url);
const BUDGET_MS = 300;
const DURATION_S = Number(process.env.LOADTEST_SECONDS ?? 10);
const CONNECTIONS = Number(process.env.LOADTEST_CONNECTIONS ?? 50);
const ROUTES = [
  '/api/v1/health',
  '/api/v1/tools',
  '/api/v1/tools/merge-pdf',
  '/api/v1/billing/plans',
];

async function startLocalApi() {
  const { createApp } = require('../server/src/app.js');
  const config = {
    nodeEnv: 'test',
    isProduction: false,
    trustProxy: 0,
    clientUrl: 'http://localhost:3000',
    apiPublicUrl: 'http://localhost:0',
    jwtSecret: 'l'.repeat(48),
    jwtSecretPrevious: null,
    guestSessionSecret: 'g'.repeat(48),
    billing: null,
    google: null,
  };
  // A database that answers at once: this measures the API's own overhead, not the network.
  const db = { query: async () => ({ rows: [], rowCount: 0 }) };
  const app = createApp({
    config,
    db,
    checks: { checkDatabase: async () => true },
    rateLimits: { authPerMinute: 1e9, uploadsPerMinute: 1e9, globalPerMinute: 1e9 },
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

const target = process.argv[2];
const local = target ? null : await startLocalApi();
const base = (target ?? local.url).replace(/\/+$/, '');
// Silence request logs while hammering the local API.
if (local) require('../server/src/utils/logger').level = 'silent';

console.log(
  `Load test: ${base} · ${CONNECTIONS} connections · ${DURATION_S} s per route · budget ${BUDGET_MS} ms\n`
);
let failed = false;
for (const route of ROUTES) {
  const result = await autocannon({
    url: `${base}${route}`,
    connections: CONNECTIONS,
    duration: DURATION_S,
  });
  const p975 = result.latency.p97_5;
  const errors = result.errors + result.timeouts + (result.non2xx ?? 0);
  const ok = p975 <= BUDGET_MS && errors === 0;
  failed ||= !ok;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${route.padEnd(28)} p50 ${String(result.latency.p50).padStart(4)} ms · ` +
      `p97.5 ${String(p975).padStart(4)} ms · ${Math.round(result.requests.average)} req/s · ${errors} errors`
  );
}
local?.close();
process.exit(failed ? 1 : 0);
