/**
 * worker/src/processors/mergePdf.js
 * T01 Merge PDF (SRS FR-T01-01…04): pages in the user's file order, each file's own page order
 * kept. Encrypted inputs → PDF_ENCRYPTED; unreadable inputs → PDF_CORRUPT naming the file.
 */

const fs = require('fs/promises');
const path = require('path');
const { PDFDocument } = require('pdf-lib');
const { ProcessingError } = require('../errors');

const pad = (n) => String(n).padStart(2, '0');
const stamp = (date) =>
  `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-` +
  `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}`;

async function mergePdf({ inputs, workDir, onProgress, now = new Date() }) {
  const merged = await PDFDocument.create();

  for (const [index, input] of inputs.entries()) {
    let pages;
    try {
      const source = await PDFDocument.load(await fs.readFile(input.path), {
        updateMetadata: false,
      });
      // Damage can also surface while reading the page tree, not only while loading.
      pages = await merged.copyPages(source, source.getPageIndices());
    } catch (err) {
      if (/encrypted/i.test(err.message)) {
        throw new ProcessingError(
          'PDF_ENCRYPTED',
          `"${input.name}" is password-protected. Unlock it first, then merge again.`
        );
      }
      throw new ProcessingError('PDF_CORRUPT', `"${input.name}" appears to be damaged.`);
    }
    for (const page of pages) merged.addPage(page);
    await onProgress?.(10 + Math.round(((index + 1) / inputs.length) * 70));
  }

  merged.setProducer('OmniConvert');
  merged.setCreator('OmniConvert Merge PDF');
  const outputPath = path.join(workDir, 'merged.pdf');
  await fs.writeFile(outputPath, await merged.save());

  return [
    {
      path: outputPath,
      name: `omniconvert-merged-${stamp(now)}.pdf`,
      mimeType: 'application/pdf',
      pageCount: merged.getPageCount(),
    },
  ];
}

module.exports = { mergePdf };
