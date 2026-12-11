/**
 * Golden corpus (SRS FR-T12-05, NFR-PERF-08): real Office documents converted through the
 * real Gotenberg, compared with the PDFs Microsoft Office itself exported.
 *
 *   GOTENBERG_URL=http://localhost:3001 npm run test:golden
 *   GOLDEN_CORPUS_DIR=/path/to/corpus  (default: worker/test/golden/corpus)
 *
 * Pass mark from the SRS: page count equal on 100 % of documents, and ≥ 95 % of pages at or
 * above the similarity threshold (GOLDEN_THRESHOLD, default 0.95). Word documents must convert
 * within 20 s (NFR-PERF-08). Skipped when Gotenberg or the corpus is missing. How to build
 * the corpus: corpus/README.md.
 */
/* eslint-disable no-console -- the printed table is this run's report */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, it, expect } from 'vitest';
import { createProcessors } from '../../src/processors/index.js';
import { comparePdfs, readManifest } from './compare.mjs';

const corpusDir = process.env.GOLDEN_CORPUS_DIR ?? path.join(import.meta.dirname, 'corpus');
const gotenbergUrl = process.env.GOTENBERG_URL;
const threshold = Number(process.env.GOLDEN_THRESHOLD ?? 0.95);
const hasCorpus = await fs
  .access(path.join(corpusDir, 'manifest.json'))
  .then(() => true)
  .catch(() => false);
const TOOL_BY_EXTENSION = {
  '.docx': 'word-to-pdf',
  '.doc': 'word-to-pdf',
  '.odt': 'word-to-pdf',
  '.rtf': 'word-to-pdf',
  '.xlsx': 'excel-to-pdf',
  '.xls': 'excel-to-pdf',
  '.ods': 'excel-to-pdf',
  '.pptx': 'powerpoint-to-pdf',
  '.ppt': 'powerpoint-to-pdf',
  '.odp': 'powerpoint-to-pdf',
};

describe.skipIf(!gotenbergUrl || !hasCorpus)('golden corpus against Gotenberg', () => {
  it(
    'keeps page counts and layout close to Microsoft Office output',
    async () => {
      const processors = createProcessors({ gotenbergUrl });
      const entries = await readManifest(corpusDir);
      const rows = [];
      for (const entry of entries) {
        const tool = entry.tool ?? TOOL_BY_EXTENSION[path.extname(entry.source).toLowerCase()];
        const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-golden-'));
        try {
          const sourcePath = path.join(corpusDir, entry.source);
          const started = performance.now();
          const { outputs } = await processors[tool]({
            inputs: [{ path: sourcePath, name: path.basename(entry.source) }],
            options: {},
            workDir,
          });
          const seconds = (performance.now() - started) / 1000;
          const result = await comparePdfs(
            await fs.readFile(path.join(corpusDir, entry.reference)),
            await fs.readFile(outputs[0].path)
          );
          rows.push({ source: entry.source, tool, seconds, ...result });
        } finally {
          await fs.rm(workDir, { recursive: true, force: true });
        }
      }

      const pages = rows.flatMap((row) => row.scores);
      const passingPages = pages.filter((score) => score >= threshold).length;
      const pageCountMisses = rows.filter((row) => row.pagesExpected !== row.pagesActual);
      const slowWord = rows.filter((row) => row.tool === 'word-to-pdf' && row.seconds > 20);
      console.table(
        rows.map((row) => ({
          document: row.source,
          pages: `${row.pagesActual}/${row.pagesExpected}`,
          worst: Math.min(...row.scores).toFixed(3),
          seconds: row.seconds.toFixed(1),
        }))
      );
      console.log(
        `${rows.length} documents · page counts equal on ${rows.length - pageCountMisses.length} · ` +
          `${passingPages}/${pages.length} pages ≥ ${threshold}`
      );
      if (rows.length < 60)
        console.warn(`FR-T12-05 asks for at least 60 documents; found ${rows.length}.`);

      expect(pageCountMisses.map((row) => row.source)).toEqual([]);
      expect(passingPages / pages.length).toBeGreaterThanOrEqual(0.95);
      expect(slowWord.map((row) => row.source)).toEqual([]);
    },
    60 * 60_000
  );
});
