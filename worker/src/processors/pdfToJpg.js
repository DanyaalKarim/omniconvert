/**
 * worker/src/processors/pdfToJpg.js
 * T05 PDF to JPG (SRS FR-T05-01…03): every page drawn by pdf.js (Apache-2.0) onto a canvas
 * (@napi-rs/canvas) and saved as a JPEG by sharp. "normal" is 150 dpi, "high" 300 dpi; very
 * large pages are drawn at a lower resolution so one page cannot exhaust memory. Fonts the PDF
 * does not embed come from pdf.js's own standard font files, never from the server.
 * One page gives one JPG; more pages (or files) arrive as one ZIP.
 */

const fs = require('fs/promises');
const path = require('path');
const { pathToFileURL } = require('url');
const sharp = require('sharp');
const { ProcessingError } = require('../errors');
const { stamp, withExtension } = require('../naming');
const { oneOrZip } = require('../zipOutputs');

const DPI = Object.freeze({ normal: 150, high: 300 });
const MAX_PIXELS = 40_000_000; // about A2 at 300 dpi; larger pages are drawn smaller
const JPEG_QUALITY = 88;

const PDFJS_ROOT = path.dirname(require.resolve('pdfjs-dist/package.json'));
const folderUrl = (folder) => `${pathToFileURL(path.join(PDFJS_ROOT, folder)).href}/`;

let libraries;
async function loadLibraries() {
  libraries ??= Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('@napi-rs/canvas'),
  ]).then(([pdfjs, canvas]) => ({ pdfjs, createCanvas: canvas.createCanvas }));
  return libraries;
}

async function openDocument(pdfjs, input) {
  const task = pdfjs.getDocument({
    data: new Uint8Array(await fs.readFile(input.path)),
    standardFontDataUrl: folderUrl('standard_fonts'),
    cMapUrl: folderUrl('cmaps'),
    cMapPacked: true,
    wasmUrl: folderUrl('wasm'),
    iccUrl: folderUrl('iccs'),
    useSystemFonts: false,
    enableXfa: false,
    verbosity: 0,
  });
  try {
    return { task, pdf: await task.promise };
  } catch (err) {
    await task.destroy().catch(() => {});
    if (err?.name === 'PasswordException') {
      throw new ProcessingError(
        'PDF_ENCRYPTED',
        `"${input.name}" is password-protected. Unlock it first, then try again.`
      );
    }
    throw new ProcessingError('PDF_CORRUPT', `"${input.name}" appears to be damaged.`);
  }
}

async function pdfToJpg({ inputs, options = {}, workDir, onProgress, signal, now = new Date() }) {
  const { pdfjs, createCanvas } = await loadLibraries();
  const dpi = DPI[options.quality] ?? DPI.normal;
  const files = [];

  for (const [fileIndex, input] of inputs.entries()) {
    const { task, pdf } = await openDocument(pdfjs, input);
    const base = withExtension(input.name, '');
    try {
      for (let number = 1; number <= pdf.numPages; number += 1) {
        if (signal?.aborted) throw signal.reason;
        const page = await pdf.getPage(number);
        const natural = page.getViewport({ scale: 1 });
        let scale = dpi / 72;
        const pixels = natural.width * natural.height * scale * scale;
        if (pixels > MAX_PIXELS) scale *= Math.sqrt(MAX_PIXELS / pixels);
        const viewport = page.getViewport({ scale });
        const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({ canvas, viewport, background: 'rgb(255,255,255)' }).promise;
        const jpeg = await sharp(await canvas.encode('png'))
          .flatten({ background: '#ffffff' })
          .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
          .withMetadata({ density: Math.round(scale * 72) })
          .toBuffer();
        page.cleanup();

        const filePath = path.join(workDir, `page-${fileIndex}-${number}.jpg`);
        await fs.writeFile(filePath, jpeg);
        files.push({
          path: filePath,
          name: pdf.numPages === 1 ? `${base}.jpg` : `${base}-page-${number}.jpg`,
          mimeType: 'image/jpeg',
          pageCount: 1,
        });
        await onProgress?.(
          10 + Math.round(((fileIndex + number / pdf.numPages) / inputs.length) * 75)
        );
      }
    } catch (err) {
      if (err instanceof ProcessingError || signal?.aborted) throw err;
      throw new ProcessingError('PDF_CORRUPT', `"${input.name}" appears to be damaged.`);
    } finally {
      await task.destroy().catch(() => {});
    }
  }

  const zipName =
    inputs.length === 1
      ? `${withExtension(inputs[0].name, '')}-jpg.zip`
      : `omniconvert-pdf-to-jpg-${stamp(now)}.zip`;
  return { engine: 'pdfjs', outputs: await oneOrZip(files, { workDir, zipName }) };
}

module.exports = { pdfToJpg, DPI };
