/**
 * worker/src/engines/documentText.js
 * A PDF's text as layout blocks (headings, paragraphs, lists, tables), page by page — the
 * shared reading step of AI Summarizer and Translate PDF. Pages without copyable text (scans)
 * are listed so the result can say "run OCR PDF first".
 */

const { ProcessingError } = require('../errors');
const { openDocument, pageText, forEachPage } = require('./pdfjs');
const { toLines, readingOrder, toBlocks, documentHeadingSizes } = require('./layout');

/**
 * @returns {Promise<{ pages: { number: number, width: number, height: number, blocks: object[] }[],
 *   scanned: number[] }>}
 */
async function readDocument(input, signal) {
  const doc = await openDocument(input);
  try {
    const raw = [];
    await forEachPage(
      doc,
      async (page, number) => {
        const { items, width, height } = await pageText(doc, page);
        raw.push({ number, width, height, lines: readingOrder(toLines(items), width) });
      },
      { signal }
    );
    if (raw.every((page) => page.lines.length === 0)) {
      throw new ProcessingError(
        'NO_TEXT_FOUND',
        `"${input.name}" has no text that can be copied (it may be scanned). Run OCR PDF first.`
      );
    }
    const { body, sizes } = documentHeadingSizes(raw.map((page) => page.lines));
    return {
      pages: raw.map(({ number, width, height, lines }) => ({
        number,
        width,
        height,
        blocks: toBlocks(lines, body, sizes),
      })),
      scanned: raw.filter((page) => page.lines.length === 0).map((page) => page.number),
    };
  } finally {
    await doc.close();
  }
}

/** Plain text of the blocks, one block per paragraph; tables as tab-separated rows. */
function plainText(pages) {
  return pages
    .flatMap((page) =>
      page.blocks.map((block) =>
        block.kind === 'table' ? block.rows.map((row) => row.join('\t')).join('\n') : block.text
      )
    )
    .filter(Boolean)
    .join('\n\n');
}

const scannedNote = (numbers) =>
  numbers.length === 0
    ? []
    : [
        `${numbers.length === 1 ? `Page ${numbers[0]} has` : `Pages ${numbers.join(', ')} have`} no copyable text (likely scanned) and ${numbers.length === 1 ? 'was' : 'were'} skipped. Run OCR PDF first to include ${numbers.length === 1 ? 'it' : 'them'}.`,
      ];

module.exports = { readDocument, plainText, scannedNote };
