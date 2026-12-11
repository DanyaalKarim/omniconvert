/**
 * worker/src/processors/comparePdf.js
 * T24 Compare PDF (SRS FR-T24-01…02): shows what changed in the text between two versions.
 * The words of both files are lined up in reading order (the `diff` library, BSD-3-Clause) and
 * the result is one PDF report:
 *   1. a summary: how many words were added and removed, and a list of the changes by page;
 *   2. the changed version's pages, with added words highlighted in green;
 *   3. the original's pages that lost words, with removed words highlighted in red.
 * Only text is compared — not pictures, colours or layout — and the report says so.
 */

const fs = require('fs/promises');
const path = require('path');
const { diffArrays } = require('diff');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const { ProcessingError } = require('../errors');
const { withExtension } = require('../naming');
const { openDocument, pageText, forEachPage, corruptError } = require('../engines/pdfjs');
const { toLines, readingOrder } = require('../engines/layout');
const { geometry, rectToUser } = require('../pageGeometry');

const ADDED = rgb(0.13, 0.7, 0.3);
const REMOVED = rgb(0.86, 0.15, 0.15);
const MAX_LISTED = 60;

/** Every word with its page and box (points as shown), in reading order. */
async function readWords(input, signal) {
  const doc = await openDocument(input);
  const words = [];
  try {
    await forEachPage(
      doc,
      async (page, number) => {
        const { items, width } = await pageText(doc, page);
        for (const line of readingOrder(toLines(items), width)) {
          for (const item of line.items) {
            const perChar = item.width / Math.max(1, item.str.length);
            for (const match of item.str.matchAll(/\S+/g)) {
              words.push({
                text: match[0],
                key: match[0].toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') || match[0],
                page: number,
                box: {
                  x: item.x + match.index * perChar,
                  y: item.top,
                  w: match[0].length * perChar,
                  h: item.size * 1.2,
                },
              });
            }
          }
        }
      },
      { signal }
    );
    return { words, pageCount: doc.pdf.numPages };
  } finally {
    await doc.close();
  }
}

/** Groups neighbouring changed words into readable runs: "Page 3: added “net 30 days”". */
function summarise(parts) {
  const changes = [];
  for (const part of parts) {
    if (!part.added && !part.removed) continue;
    const words = part.value;
    const byPage = new Map();
    for (const word of words) {
      if (!byPage.has(word.page)) byPage.set(word.page, []);
      byPage.get(word.page).push(word.text);
    }
    for (const [page, texts] of byPage) {
      changes.push({ kind: part.added ? 'added' : 'removed', page, text: texts.join(' ') });
    }
  }
  return changes;
}

function writable(font, text) {
  const supported = new Set(font.getCharacterSet());
  return [...text].map((ch) => (supported.has(ch.codePointAt(0)) ? ch : '?')).join('');
}

/** Breaks text into lines no wider than `width` at `size`. */
function wrap(font, text, size, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

async function comparePdf({ inputs, workDir, onProgress, signal }) {
  if (inputs.length !== 2) {
    throw new ProcessingError(
      'TOO_FEW_FILES',
      'Add exactly 2 PDFs: the original and the changed version.'
    );
  }
  const [oldInput, newInput] = inputs;
  const before = await readWords(oldInput, signal);
  await onProgress?.(30);
  const after = await readWords(newInput, signal);
  await onProgress?.(50);
  if (before.words.length === 0 && after.words.length === 0) {
    throw new ProcessingError(
      'NO_TEXT_FOUND',
      'Neither PDF has text that can be compared (they may be scanned). Run OCR PDF on both first.'
    );
  }

  const parts = diffArrays(before.words, after.words, { comparator: (a, b) => a.key === b.key });
  const added = parts.filter((p) => p.added).flatMap((p) => p.value);
  const removed = parts.filter((p) => p.removed).flatMap((p) => p.value);
  const changes = summarise(parts);

  const report = await PDFDocument.create();
  report.setTitle(`Comparison of ${oldInput.name} and ${newInput.name}`);
  const font = await report.embedFont(StandardFonts.Helvetica);
  const bold = await report.embedFont(StandardFonts.HelveticaBold);

  // 1. Summary pages (A4).
  let page = report.addPage([595, 842]);
  let y = 780;
  const write = (text, { size = 11, f = font, color = rgb(0.1, 0.1, 0.12), indent = 0 } = {}) => {
    for (const line of wrap(f, writable(f, text), size, 483 - indent)) {
      if (y < 60) {
        page = report.addPage([595, 842]);
        y = 780;
      }
      page.drawText(line, { x: 56 + indent, y, size, font: f, color });
      y -= size * 1.45;
    }
  };
  write('Comparison', { size: 22, f: bold });
  y -= 6;
  write(
    `Original: ${oldInput.name} (${before.pageCount} page${before.pageCount === 1 ? '' : 's'})`
  );
  write(`Changed: ${newInput.name} (${after.pageCount} page${after.pageCount === 1 ? '' : 's'})`);
  y -= 8;
  if (changes.length === 0) {
    write('The text of both files is the same.', { size: 13, f: bold });
  } else {
    write(
      `${added.length} word${added.length === 1 ? '' : 's'} added, ${removed.length} removed.`,
      {
        size: 13,
        f: bold,
      }
    );
    y -= 6;
    for (const change of changes.slice(0, MAX_LISTED)) {
      const verb = change.kind === 'added' ? 'Added on page' : 'Removed from page';
      write(`${verb} ${change.page}: “${change.text.slice(0, 300)}”`, {
        color: change.kind === 'added' ? ADDED : REMOVED,
        indent: 8,
      });
    }
    if (changes.length > MAX_LISTED)
      write(`…and ${changes.length - MAX_LISTED} more changes.`, { indent: 8 });
  }
  y -= 10;
  write('Only text is compared. Changes to pictures, colours or layout are not shown.', {
    size: 9,
    color: rgb(0.4, 0.4, 0.45),
  });
  await onProgress?.(65);

  // 2–3. Highlighted pages.
  const highlight = async (input, words, color, label) => {
    const pagesWithChanges = [...new Set(words.map((w) => w.page))].sort((a, b) => a - b);
    if (pagesWithChanges.length === 0) return;
    const sourcePdf = await PDFDocument.load(await fs.readFile(input.path), {
      updateMetadata: false,
    }).catch(() => {
      throw corruptError(input.name);
    });
    const copied = await report.copyPages(
      sourcePdf,
      pagesWithChanges.map((n) => n - 1)
    );
    copied.forEach((copy, index) => {
      const number = pagesWithChanges[index];
      report.addPage(copy);
      const g = geometry(copy);
      for (const word of words.filter((w) => w.page === number)) {
        copy.drawRectangle({ ...rectToUser(g, word.box), color, opacity: 0.3 });
      }
      const tag = rectToUser(g, { x: 8, y: 6, w: 1, h: 1 });
      copy.drawText(writable(font, `${label} — page ${number}`), {
        x: tag.x,
        y: tag.y - 8,
        size: 8,
        font,
        color,
      });
    });
  };
  await highlight(newInput, added, ADDED, `Changed: ${newInput.name}`);
  await highlight(oldInput, removed, REMOVED, `Original: ${oldInput.name}`);
  await onProgress?.(85);

  const filePath = path.join(workDir, 'comparison.pdf');
  await fs.writeFile(filePath, await report.save());
  return {
    engine: 'pdfjs-diff',
    fidelity: {
      gate: 'report',
      notes: [
        changes.length === 0
          ? 'No differences in the text.'
          : `${added.length} word${added.length === 1 ? '' : 's'} added and ${removed.length} removed.`,
      ],
    },
    outputs: [
      {
        path: filePath,
        name: `comparison-${withExtension(oldInput.name, '')}-vs-${withExtension(newInput.name, '')}.pdf`.slice(
          0,
          200
        ),
        mimeType: 'application/pdf',
        pageCount: report.getPageCount(),
      },
    ],
  };
}

module.exports = { comparePdf, summarise };
