/**
 * Visual comparison for the golden corpus (SRS FR-T12-05): renders both PDFs with pdf.js at
 * a small, fixed size, in greyscale, and scores each page pair from 0 (nothing alike) to 1
 * (identical) as 1 − mean absolute pixel difference. Small sizes ignore anti-aliasing and
 * sub-pixel font differences, and catch what users notice: moved blocks, lost images, wrapped
 * lines, missing tables.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const sharp = require('sharp');
const PDFJS_ROOT = path.dirname(require.resolve('pdfjs-dist/package.json'));
const folderUrl = (folder) => `${pathToFileURL(path.join(PDFJS_ROOT, folder)).href}/`;

export const RENDER_WIDTH = 240;
const COMPARE = { width: 120, height: 170 };

/** Greyscale pixels per page, each resized to the same box. */
export async function renderPages(buffer) {
  const [pdfjs, { createCanvas }] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('@napi-rs/canvas'),
  ]);
  const task = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    standardFontDataUrl: folderUrl('standard_fonts'),
    cMapUrl: folderUrl('cmaps'),
    cMapPacked: true,
    wasmUrl: folderUrl('wasm'),
    useSystemFonts: false,
    verbosity: 0,
  });
  const pdf = await task.promise;
  try {
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: RENDER_WIDTH / base.width });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvas, viewport, background: 'rgb(255,255,255)' }).promise;
      const pixels = await sharp(canvas.toBuffer('image/png'))
        .greyscale()
        .resize(COMPARE.width, COMPARE.height, { fit: 'fill' })
        .raw()
        .toBuffer();
      pages.push(pixels);
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

export function similarity(a, b) {
  let total = 0;
  for (let i = 0; i < a.length; i += 1) total += Math.abs(a[i] - b[i]);
  return 1 - total / (a.length * 255);
}

/**
 * @returns {Promise<{ pagesExpected: number, pagesActual: number, scores: number[] }>}
 *   scores: one per page both files have
 */
export async function comparePdfs(referenceBuffer, actualBuffer) {
  const [reference, actual] = await Promise.all([
    renderPages(referenceBuffer),
    renderPages(actualBuffer),
  ]);
  const scores = [];
  for (let i = 0; i < Math.min(reference.length, actual.length); i += 1) {
    scores.push(similarity(reference[i], actual[i]));
  }
  return { pagesExpected: reference.length, pagesActual: actual.length, scores };
}

export async function readManifest(dir) {
  const file = path.join(dir, 'manifest.json');
  const entries = JSON.parse(await fs.readFile(file, 'utf8'));
  if (!Array.isArray(entries)) throw new Error(`${file} must be a JSON array`);
  return entries;
}
