/**
 * worker/src/engines/pdfjs.js
 * pdf.js (Apache-2.0) for every tool that reads or draws pages: opening a PDF safely, drawing
 * a page onto a canvas (@napi-rs/canvas), and reading its text with positions. Fonts the PDF
 * does not embed come from pdf.js's own standard font files, never from the server, and XFA
 * and scripts are never run.
 *
 * Positions are in PDF points with the origin at the top left of the page as it is shown
 * (rotation applied), so the tools that place things on a page all agree.
 */

const fs = require('fs/promises');
const path = require('path');
const { pathToFileURL } = require('url');
const { ProcessingError } = require('../errors');

const PDFJS_ROOT = path.dirname(require.resolve('pdfjs-dist/package.json'));
const folderUrl = (folder) => `${pathToFileURL(path.join(PDFJS_ROOT, folder)).href}/`;

/** About A2 at 300 dpi: larger pages are drawn at a lower resolution so memory stays bounded. */
const MAX_PIXELS = 40_000_000;

let libraries;
async function loadLibraries() {
  libraries ??= Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('@napi-rs/canvas'),
  ]).then(([pdfjs, canvas]) => ({ pdfjs, createCanvas: canvas.createCanvas }));
  return libraries;
}

const encryptedError = (name) =>
  new ProcessingError(
    'PDF_ENCRYPTED',
    `"${name}" is password-protected. Unlock it first, then try again.`
  );
const corruptError = (name) =>
  new ProcessingError('PDF_CORRUPT', `"${name}" appears to be damaged.`);

/**
 * Opens a PDF from disk (or from bytes). Call `close()` when done.
 * @param {{ path?: string, bytes?: Uint8Array, name: string }} input
 * @returns {Promise<{ pdf: object, pdfjs: object, createCanvas: Function, close: () => Promise<void> }>}
 */
async function openDocument(input) {
  const { pdfjs, createCanvas } = await loadLibraries();
  const data = input.bytes
    ? new Uint8Array(input.bytes)
    : new Uint8Array(await fs.readFile(input.path));
  const task = pdfjs.getDocument({
    data,
    standardFontDataUrl: folderUrl('standard_fonts'),
    cMapUrl: folderUrl('cmaps'),
    cMapPacked: true,
    wasmUrl: folderUrl('wasm'),
    iccUrl: folderUrl('iccs'),
    useSystemFonts: false,
    enableXfa: false,
    isEvalSupported: false,
    verbosity: 0,
  });
  try {
    const pdf = await task.promise;
    return { pdf, pdfjs, createCanvas, close: () => task.destroy().catch(() => {}) };
  } catch (err) {
    await task.destroy().catch(() => {});
    if (err?.name === 'PasswordException') throw encryptedError(input.name);
    throw corruptError(input.name);
  }
}

/**
 * Draws a page at `dpi` (lowered for very large pages) on a white background.
 * `decorate(ctx, scale)` may draw on top before the image is taken (e.g. redaction boxes).
 * @returns {Promise<{ png: Buffer, width: number, height: number, scale: number }>}
 */
async function renderPage(doc, page, { dpi = 150, decorate } = {}) {
  const natural = page.getViewport({ scale: 1 });
  let scale = dpi / 72;
  const pixels = natural.width * natural.height * scale * scale;
  if (pixels > MAX_PIXELS) scale *= Math.sqrt(MAX_PIXELS / pixels);
  const viewport = page.getViewport({ scale });
  const canvas = doc.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({ canvas, viewport, background: 'rgb(255,255,255)' }).promise;
  if (decorate) decorate(canvas.getContext('2d'), scale);
  const png = await canvas.encode('png');
  return { png, width: canvas.width, height: canvas.height, scale };
}

/**
 * The page's text pieces with positions, in reading order of the content stream.
 * Each item: { str, x, top, width, height, size } in points from the top left.
 */
async function pageText(doc, page) {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent({ disableNormalization: false });
  const items = [];
  for (const item of content.items) {
    if (typeof item.str !== 'string' || item.str.length === 0) continue;
    const tx = doc.pdfjs.Util.transform(viewport.transform, item.transform);
    const size = Math.hypot(tx[2], tx[3]) || Math.abs(item.height) || 1;
    const vertical = Math.abs(tx[1]) > Math.abs(tx[0]);
    const width = vertical ? Math.abs(item.height) : Math.abs(item.width);
    items.push({
      str: item.str,
      x: tx[4],
      top: tx[5] - size,
      width,
      height: size,
      size,
      vertical,
    });
  }
  return { items, width: viewport.width, height: viewport.height };
}

/** Runs `fn(page, number)` for each page and always releases the page afterwards. */
async function forEachPage(doc, fn, { signal } = {}) {
  for (let number = 1; number <= doc.pdf.numPages; number += 1) {
    if (signal?.aborted) throw signal.reason;
    const page = await doc.pdf.getPage(number);
    try {
      await fn(page, number);
    } finally {
      page.cleanup();
    }
  }
}

module.exports = {
  openDocument,
  renderPage,
  pageText,
  forEachPage,
  encryptedError,
  corruptError,
  MAX_PIXELS,
};
