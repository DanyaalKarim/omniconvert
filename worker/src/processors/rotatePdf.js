/**
 * worker/src/processors/rotatePdf.js
 * T06 Rotate PDF (SRS FR-T06-01…03), with qpdf: every page of a file is turned clockwise by
 * the angle chosen for that file, on top of any rotation it already has. Page content is not
 * re-encoded. Files left at 0° are passed through unchanged, so a batch keeps its order.
 */

const fs = require('fs/promises');
const path = require('path');
const { stamp, withExtension } = require('../naming');
const { oneOrZip } = require('../zipOutputs');
const { openPdf, transform, IN, OUT } = require('./pdfFile');

async function rotatePdf({ inputs, options = {}, workDir, onProgress, now = new Date() }) {
  const files = [];
  for (const [index, input] of inputs.entries()) {
    const angle = options.rotations?.[index] ?? 0;
    const { bytes, pages } = await openPdf(input);
    const content =
      angle === 0
        ? bytes
        : await transform(bytes, [IN, `--rotate=+${angle}`, '--', OUT], input.name);
    const filePath = path.join(workDir, `rotated-${index}.pdf`);
    await fs.writeFile(filePath, content);
    files.push({
      path: filePath,
      name: withExtension(input.name, '.pdf'),
      mimeType: 'application/pdf',
      pageCount: pages,
    });
    await onProgress?.(10 + Math.round(((index + 1) / inputs.length) * 75));
  }
  return {
    engine: 'qpdf',
    outputs: await oneOrZip(files, { workDir, zipName: `omniconvert-rotated-${stamp(now)}.zip` }),
  };
}

module.exports = { rotatePdf };
