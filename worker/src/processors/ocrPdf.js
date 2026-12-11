/**
 * worker/src/processors/ocrPdf.js
 * T21 OCR PDF (SRS FR-T21-01…03): makes scanned PDFs searchable. Each page that has no text
 * of its own is drawn at 300 dpi and read by Tesseract; the words are then written onto the
 * original page as invisible text at the same positions. The page's own content is never
 * changed or re-compressed, so the document looks exactly as before but can be searched,
 * selected and copied.
 *
 * "needed" (default) skips pages that already carry text; "all" reads every page (useful when
 * a page mixes typed text with scanned parts).
 */

const fs = require('fs/promises');
const path = require('path');
const { PDFDocument, StandardFonts } = require('pdf-lib');
const { ProcessingError } = require('../errors');
const { stamp, withExtension } = require('../naming');
const { oneOrZip } = require('../zipOutputs');
const { openDocument, renderPage, pageText, corruptError } = require('../engines/pdfjs');
const { recognise } = require('../engines/ocr');
const { geometry, textOrigin } = require('../pageGeometry');

const OCR_DPI = 300;
const MIN_CONFIDENCE = 20; // below this Tesseract is guessing; such words are left out

/** Keeps only characters the standard font can write, so a stray symbol never fails a page. */
function writable(font, text) {
  const supported = new Set(font.getCharacterSet());
  return [...text].filter((ch) => supported.has(ch.codePointAt(0))).join('');
}

async function ocrOne({ input, options, signal, onPage }) {
  const doc = await openDocument(input);
  const target = await PDFDocument.load(await fs.readFile(input.path), {
    updateMetadata: false,
  }).catch(() => {
    throw corruptError(input.name);
  });
  const font = await target.embedFont(StandardFonts.Helvetica);
  const pages = target.getPages();
  const stats = { read: 0, skipped: 0, words: 0, confidence: [] };

  try {
    for (let number = 1; number <= doc.pdf.numPages; number += 1) {
      if (signal?.aborted) throw signal.reason;
      const page = await doc.pdf.getPage(number);
      try {
        if (options.pages !== 'all') {
          const { items } = await pageText(doc, page);
          if (items.some((item) => item.str.trim() !== '')) {
            stats.skipped += 1;
            continue;
          }
        }
        const rendered = await renderPage(doc, page, { dpi: OCR_DPI });
        const result = await recognise(rendered.png, { language: options.language ?? 'eng' });
        const targetPage = pages[number - 1];
        const shown = geometry(targetPage);
        for (const word of result.words) {
          if (word.confidence < MIN_CONFIDENCE) continue;
          const text = writable(font, word.text);
          if (!text) continue;
          // Pixels as shown → points as shown → user space (rotation and offsets handled).
          const along = (word.x1 - word.x0) / rendered.scale;
          const across = (word.y1 - word.y0) / rendered.scale;
          const unit = font.widthOfTextAtSize(text, 1);
          if (along <= 0 || across <= 0 || unit <= 0) continue;
          const size = Math.min(along / unit, across * 1.6);
          const origin = textOrigin(
            shown,
            word.x0 / rendered.scale,
            word.y1 / rendered.scale - across * 0.2
          );
          targetPage.drawText(text, {
            x: origin.x,
            y: origin.y,
            size,
            font,
            opacity: 0, // invisible, but selectable and searchable
            rotate: origin.rotate,
          });
          stats.words += 1;
        }
        stats.read += 1;
        if (result.words.length) stats.confidence.push(result.confidence);
      } finally {
        page.cleanup();
        await onPage?.(number, doc.pdf.numPages);
      }
    }
  } finally {
    await doc.close();
  }
  return { bytes: Buffer.from(await target.save()), pages: pages.length, stats };
}

async function ocrPdf({ inputs, options = {}, workDir, onProgress, signal, now = new Date() }) {
  const files = [];
  const notes = [];
  for (const [index, input] of inputs.entries()) {
    const { bytes, pages, stats } = await ocrOne({
      input,
      options,
      signal,
      onPage: (number, total) =>
        onProgress?.(10 + Math.round(((index + number / total) / inputs.length) * 75)),
    });
    if (stats.read > 0 && stats.words === 0 && stats.skipped === 0) {
      throw new ProcessingError(
        'NO_TEXT_FOUND',
        `No text could be read in "${input.name}". Check that the scan is sharp and the right way up.`
      );
    }
    const filePath = path.join(workDir, `ocr-${index}.pdf`);
    await fs.writeFile(filePath, bytes);
    files.push({
      path: filePath,
      name: withExtension(input.name, '.pdf'),
      mimeType: 'application/pdf',
      pageCount: pages,
    });
    const prefix = inputs.length > 1 ? `${input.name}: ` : '';
    if (stats.read > 0) {
      const average = stats.confidence.length
        ? Math.round(stats.confidence.reduce((a, b) => a + b, 0) / stats.confidence.length)
        : 0;
      notes.push(
        `${prefix}Text recognised on ${stats.read} page${stats.read === 1 ? '' : 's'} ` +
          `(${stats.words} words, about ${average}% confidence).`
      );
    }
    if (stats.skipped > 0) {
      notes.push(
        `${prefix}${stats.skipped} page${stats.skipped === 1 ? '' : 's'} already had text and ` +
          `${stats.skipped === 1 ? 'was' : 'were'} left as ${stats.skipped === 1 ? 'it was' : 'they were'}.`
      );
    }
  }
  return {
    engine: 'tesseract',
    fidelity: { gate: 'report', notes },
    outputs: await oneOrZip(files, { workDir, zipName: `omniconvert-ocr-${stamp(now)}.zip` }),
  };
}

module.exports = { ocrPdf };
