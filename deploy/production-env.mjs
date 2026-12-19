#!/usr/bin/env node
/**
 * Production settings helper (run on your own computer, from the repository root).
 *
 *   node deploy/production-env.mjs worker   writes deploy/oracle/worker.env (git-ignored) from
 *                                           server/.env with a fresh TASK_SECRET_KEY. Prints no
 *                                           secret values.
 *   node deploy/production-env.mjs render   prints the values to paste into Render's Blueprint
 *                                           form. Run it yourself; the output contains secrets.
 *                                           Render generates TASK_SECRET_KEY; copy it into
 *                                           worker.env if you add a separate worker later.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../server/package.json', import.meta.url));
const dotenv = require('dotenv');
const read = (path) => (existsSync(path) ? dotenv.parse(readFileSync(path)) : {});

const local = read('server/.env');
const workerPath = 'deploy/oracle/worker.env';
const SHARED = [
  'DATABASE_URL',
  'REDIS_URL',
  'STORAGE_ENDPOINT',
  'STORAGE_BUCKET',
  'STORAGE_ACCESS_KEY_ID',
  'STORAGE_SECRET_ACCESS_KEY',
];

const command = process.argv[2];
if (command === 'worker') {
  const missing = SHARED.filter((key) => !local[key]);
  if (missing.length) throw new Error(`server/.env is missing ${missing.join(', ')}`);
  const existing = read(workerPath);
  const template = readFileSync('deploy/oracle/worker.env.example', 'utf8');
  const values = {
    ...Object.fromEntries(SHARED.map((key) => [key, local[key]])),
    // Keep an existing key so the API and worker stay paired; otherwise make a new one.
    TASK_SECRET_KEY: existing.TASK_SECRET_KEY || randomBytes(32).toString('hex'),
  };
  const out = template.replace(/^([A-Z0-9_]+)=.*$/gm, (line, key) =>
    key in values ? `${key}=${values[key]}` : key in existing ? `${key}=${existing[key]}` : line
  );
  writeFileSync(workerPath, out, { mode: 0o600 });
  console.log(
    `Wrote ${workerPath} (${Object.keys(values).length} values set; contents not shown).`
  );
} else if (command === 'render') {
  const missing = SHARED.filter((key) => !local[key]);
  if (missing.length) throw new Error(`server/.env is missing ${missing.join(', ')}`);
  const web = process.argv[3] || 'https://omniconvert-web.onrender.com';
  const api = process.argv[4] || 'https://omniconvert-api.onrender.com';
  const office = process.argv[5] || 'https://omniconvert-office.onrender.com';
  const rows = [
    ['omniconvert-api', 'CLIENT_URL', web],
    ['omniconvert-api', 'API_PUBLIC_URL', web],
    ['omniconvert-api', 'GOTENBERG_URL', office],
    ...SHARED.map((key) => ['omniconvert-api', key, local[key]]),
    ['omniconvert-web', 'NEXT_PUBLIC_SITE_URL', web],
    ['omniconvert-web', 'API_PROXY_TARGET', `${api}/api/v1`],
    ['omniconvert-web', 'API_URL', `${api}/api/v1`],
  ];
  console.log('Paste these into the Render Blueprint form. Leave every other field empty.\n');
  for (const [service, key, value] of rows)
    console.log(`${service.padEnd(16)} ${key.padEnd(26)} ${value}`);
} else {
  console.log(
    'Usage: node deploy/production-env.mjs worker | render [webUrl] [apiUrl] [officeUrl]'
  );
  process.exit(1);
}
