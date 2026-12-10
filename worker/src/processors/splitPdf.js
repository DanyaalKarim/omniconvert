/**
 * worker/src/processors/splitPdf.js
 * T03 Split PDF (SRS FR-T03-01…05), with qpdf: pages are copied as they are, with their fonts,
 * links and annotations.
 *   - ranges: "1-3,5,8-" → one PDF per range, or all of them in one PDF ("merge")
 *   - every-page: one PDF per page
 * Several PDFs arrive as one ZIP.
 */

const fs = require('fs/promises');
const path = require('path');
const { ProcessingError } = require('../errors');
const { withExtension } = require('../naming');
const { oneOrZip } = require('../zipOutputs');
const { runQpdf, succeeded } = require('../engines/qpdf');
const { openPdf, transform, corrupt, IN, OUT } = require('./pdfFile');

/** "1-3,5,8-" with 10 pages → [[1,3],[5,5],[8,10]]; throws for pages outside the document. */
function parseRanges(text, pageCount) {
  const ranges = String(text ?? '')
    .replace(/\s+/g, '')
    .split(',')
    .filter(Boolean)
    .map((part) => {
      const [fromText, toText] = part.split('-');
      const from = Number(fromText);
      const to = part.includes('-') ? (toText === '' ? pageCount : Number(toText)) : from;
      return [from, to];
    });
  const valid =
    ranges.length > 0 &&
    ranges.every(
      ([from, to]) =>
        Number.isInteger(from) &&
        Number.isInteger(to) &&
        from >= 1 &&
        to >= 1 &&
        from <= pageCount &&
        to <= pageCount
    );
  if (!valid) {
    throw new ProcessingError(
      'PAGE_RANGE_INVALID',
      `This PDF has ${pageCount} pages. Use page numbers from 1 to ${pageCount}.`
    );
  }
  return ranges;
}

const rangeLabel = ([from, to]) => (from === to ? `page-${from}` : `pages-${from}-${to}`);
const qpdfRange = ([from, to]) => (from === to ? `${from}` : `${from}-${to}`);

async function splitPdf({ inputs, options = {}, workDir, onProgress }) {
  const [input] = inputs;
  const { bytes, pages } = await openPdf(input);
  const base = withExtension(input.name, '');
  const files = [];
  const write = async (name, content) => {
    const filePath = path.join(workDir, `split-${files.length}.pdf`);
    await fs.writeFile(filePath, content);
    files.push({ path: filePath, name, mimeType: 'application/pdf' });
  };

  if (options.mode === 'every-page') {
    const result = await runQpdf(['--split-pages', IN, '/pages/page-%d.pdf'], {
      files: { [IN]: bytes },
      folder: '/pages',
    });
    if (!succeeded(result.code)) throw corrupt(input.name);
    const written = Object.entries(result.outputs)
      .map(([name, content]) => [Number(name.match(/page-(\d+)\.pdf$/)?.[1]), content])
      .sort(([a], [b]) => a - b);
    for (const [number, content] of written) {
      await write(`${base}-page-${number}.pdf`, content);
      files.at(-1).pageCount = 1;
    }
  } else {
    const ranges = parseRanges(options.ranges, pages);
    if (options.merge === 'yes') {
      const content = await transform(
        bytes,
        [IN, '--pages', '.', ranges.map(qpdfRange).join(','), '--', OUT],
        input.name
      );
      await write(`${base}-selected-pages.pdf`, content);
      files.at(-1).pageCount = ranges.reduce((sum, [from, to]) => sum + Math.abs(to - from) + 1, 0);
    } else {
      for (const [index, range] of ranges.entries()) {
        const content = await transform(
          bytes,
          [IN, '--pages', '.', qpdfRange(range), '--', OUT],
          input.name
        );
        await write(`${base}-${rangeLabel(range)}.pdf`, content);
        files.at(-1).pageCount = Math.abs(range[1] - range[0]) + 1;
        await onProgress?.(10 + Math.round(((index + 1) / ranges.length) * 75));
      }
    }
  }

  return {
    engine: 'qpdf',
    outputs: await oneOrZip(files, { workDir, zipName: `${base}-split.zip` }),
  };
}

module.exports = { splitPdf, parseRanges };
