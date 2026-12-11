/**
 * loadtest/processing.mjs — processing time per tool (SRS NFR-PERF-04, NFR-PERF-05).
 *
 *   npm run loadtest:processing              quick: 1/8 of the SRS sizes (any laptop)
 *   npm run loadtest:processing -- --full    the SRS sizes: 20 PDFs / 80 MB, 30 photos,
 *                                            a 25 MB PDF (needs ~2 GB free memory)
 *
 * Runs each processor 3 times on generated files and compares the slowest run (a stand-in for
 * p95 on so few runs) with the SRS budget, scaled down in quick mode. Office tools need
 * Gotenberg and are measured by the golden corpus run instead (worker/test/golden).
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';

const require = createRequire(import.meta.url);
const { PDFDocument } = require('pdf-lib');
const sharp = require('sharp');
const { PROCESSORS } = require('../worker/src/processors/index.js');

const FULL = process.argv.includes('--full');
const SCALE = FULL ? 1 : 1 / 8;
const RUNS = 3;
const MB = 1024 * 1024;

/** A JPEG of random noise (does not compress), about `bytes` large. */
async function noiseJpeg(bytes) {
  const side = Math.max(64, Math.round(Math.sqrt(bytes / 1.1)));
  const raw = Buffer.alloc(side * side * 3);
  for (let i = 0; i < raw.length; i += 1) raw[i] = (Math.random() * 256) | 0;
  return sharp(raw, { raw: { width: side, height: side, channels: 3 } })
    .jpeg({ quality: 92 })
    .toBuffer();
}

async function pdfOfSize(bytes, pages = 10) {
  const pdf = await PDFDocument.create();
  const image = await pdf.embedJpg(await noiseJpeg(bytes / pages));
  for (let i = 0; i < pages; i += 1) {
    const page = pdf.addPage([595, 842]);
    page.drawImage(image, { x: 40, y: 140, width: 515, height: 560 });
  }
  return Buffer.from(await pdf.save());
}

async function time(name, budgetSeconds, makeInputs, options = {}) {
  const durations = [];
  for (let run = 0; run < RUNS; run += 1) {
    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-perf-'));
    try {
      const inputs = await makeInputs(workDir);
      const started = performance.now();
      await PROCESSORS[name]({ inputs, options, workDir });
      durations.push((performance.now() - started) / 1000);
    } finally {
      await fs.rm(workDir, { recursive: true, force: true });
    }
  }
  const slowest = Math.max(...durations);
  const budget = budgetSeconds * (FULL ? 1 : Math.max(SCALE * 2, 0.25));
  const ok = slowest <= budget;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(13)} slowest ${slowest.toFixed(2).padStart(6)} s · budget ${budget.toFixed(1)} s`
  );
  return ok;
}

async function writeAll(workDir, buffers, extension) {
  return Promise.all(
    buffers.map(async (buffer, index) => {
      const filePath = path.join(workDir, `in-${index}.${extension}`);
      await fs.writeFile(filePath, buffer);
      return { path: filePath, name: `in-${index}.${extension}` };
    })
  );
}

console.log(
  `Processing benchmark (${FULL ? 'SRS sizes' : 'quick, 1/8 size'}), ${RUNS} runs each\n`
);
const pdf25 = await pdfOfSize(25 * MB * SCALE);
const parts = await Promise.all(
  Array.from({ length: 20 }, () => pdfOfSize((80 * MB * SCALE) / 20, 3))
);
const photos = await Promise.all(Array.from({ length: 30 }, () => noiseJpeg(4 * MB * SCALE)));
const one = (workDir) => writeAll(workDir, [pdf25], 'pdf');

const results = [
  // NFR-PERF-04
  await time('merge-pdf', 10, (dir) => writeAll(dir, parts, 'pdf')),
  await time('image-to-pdf', 15, (dir) => writeAll(dir, photos, 'jpg')),
  // NFR-PERF-05
  await time('split-pdf', 15, one, { mode: 'every-page' }),
  await time('rotate-pdf', 15, one, { rotations: [90] }),
  await time('protect-pdf', 15, one, { password: 'load-test-password' }),
  await time('compress-pdf', 15, one, { level: 'recommended' }),
];
process.exit(results.every(Boolean) ? 0 : 1);
