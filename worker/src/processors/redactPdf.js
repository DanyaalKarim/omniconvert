/**
 * worker/src/processors/redactPdf.js
 * T25 Redact PDF (SRS FR-T25-01…03): permanently removes content, not just covers it.
 *
 * What is redacted: areas the user drew (fractions of the shown page) and every place a search
 * term appears. Each page with something to redact is drawn as a picture at 200 dpi with solid
 * black boxes painted in, and replaces the original page — so the text, images and vector
 * content under the boxes no longer exist in the file. Pages with nothing to redact are kept as
 * they are.
 *
 * Hidden places that could still leak are cleared too: document metadata (title, author, XMP),
 * bookmarks, form fields, and comments (links are kept). Before the file is returned, it is read
 * again: redacted pages must contain no text at all, and no search term may appear anywhere —
 * otherwise the task fails rather than return a file that only looks redacted.
 */

const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');
const { PDFDocument, PDFName } = require('pdf-lib');
const { ProcessingError } = require('../errors');
const { withExtension } = require('../naming');
const {
  openDocument,
  renderPage,
  pageText,
  forEachPage,
  corruptError,
} = require('../engines/pdfjs');

const REDACT_DPI = 200;
const PAD = 1.5; // points added around a found term so glyph edges are covered too

/** "Jane Doe, 4111 1111" → ["jane doe", "4111 1111"] */
function parseTerms(text) {
  return [
    ...new Set(
      String(text ?? '')
        .split(/[,\n]/)
        .map((term) => term.trim().toLowerCase())
        .filter((term) => term.length > 0)
    ),
  ];
}

/**
 * Where the terms appear on a page, as boxes in points as shown. A term found inside a text
 * piece is placed by its share of the piece's characters (pieces are usually a word or a line).
 * Terms split across pieces are found by joining each line's pieces.
 */
function findTerms(items, terms) {
  const boxes = [];
  if (terms.length === 0) return boxes;
  // Join pieces on the same line so "Jane" + "Doe" can match "jane doe".
  const rows = [];
  for (const item of items.filter((i) => !i.vertical).sort((a, b) => a.top - b.top || a.x - b.x)) {
    const row = rows.find((r) => Math.abs(r.top - item.top) <= item.size * 0.5);
    if (row) row.items.push(item);
    else rows.push({ top: item.top, items: [item] });
  }
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
    let text = '';
    const spans = []; // character index → item
    for (const item of row.items) {
      if (text && !text.endsWith(' ')) {
        text += ' ';
        spans.push(null);
      }
      for (let i = 0; i < item.str.length; i += 1) spans.push({ item, i });
      text += item.str;
    }
    const lower = text.toLowerCase();
    for (const term of terms) {
      for (let at = lower.indexOf(term); at !== -1; at = lower.indexOf(term, at + 1)) {
        const covered = spans.slice(at, at + term.length).filter(Boolean);
        for (const item of new Set(covered.map((c) => c.item))) {
          const chars = covered.filter((c) => c.item === item).map((c) => c.i);
          const perChar = item.width / Math.max(1, item.str.length);
          const from = Math.min(...chars);
          const to = Math.max(...chars) + 1;
          boxes.push({
            x: item.x + from * perChar - PAD,
            y: item.top - PAD,
            w: (to - from) * perChar + PAD * 2,
            h: item.size * 1.25 + PAD * 2,
          });
        }
      }
    }
  }
  return boxes;
}

/** Removes everything outside the pages that could repeat redacted content. */
function stripHiddenContent(pdf) {
  pdf.setTitle('');
  pdf.setAuthor('');
  pdf.setSubject('');
  pdf.setKeywords([]);
  pdf.setCreator('OmniConvert');
  pdf.setProducer('OmniConvert');
  for (const key of ['Metadata', 'Outlines', 'AcroForm', 'Names', 'OpenAction', 'PieceInfo']) {
    pdf.catalog.delete(PDFName.of(key));
  }
  for (const page of pdf.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    const links = annots
      .asArray()
      .filter(
        (ref) => pdf.context.lookup(ref)?.get?.(PDFName.of('Subtype'))?.toString() === '/Link'
      );
    if (links.length > 0) page.node.set(PDFName.of('Annots'), pdf.context.obj(links));
    else page.node.delete(PDFName.of('Annots'));
  }
}

async function redactPdf({ inputs, options = {}, workDir, onProgress, signal }) {
  const input = inputs[0];
  const terms = parseTerms(options.terms);
  const regions = Array.isArray(options.regions) ? options.regions : [];
  const source = await openDocument(input);
  const original = await PDFDocument.load(await fs.readFile(input.path), {
    updateMetadata: false,
  }).catch(() => {
    throw corruptError(input.name);
  });
  const output = await PDFDocument.create();
  const pageTotal = source.pdf.numPages;
  const maxRegionPage = Math.max(0, ...regions.map((r) => r.page));
  if (maxRegionPage > pageTotal) {
    throw new ProcessingError(
      'PAGE_OUT_OF_RANGE',
      `This PDF has ${pageTotal} page${pageTotal === 1 ? '' : 's'}; an area was marked on page ${maxRegionPage}.`
    );
  }

  const redactedPages = [];
  let areas = 0;
  let matches = 0;
  try {
    await forEachPage(
      source,
      async (page, number) => {
        const { items, width, height } = await pageText(source, page);
        const found = findTerms(items, terms);
        const drawn = regions
          .filter((region) => region.page === number)
          .map((r) => ({ x: r.x * width, y: r.y * height, w: r.w * width, h: r.h * height }));
        const boxes = [...drawn, ...found];
        matches += found.length;
        areas += drawn.length;

        if (boxes.length === 0) {
          const [copied] = await output.copyPages(original, [number - 1]);
          output.addPage(copied);
        } else {
          const { png } = await renderPage(source, page, {
            dpi: REDACT_DPI,
            decorate: (ctx, scale) => {
              ctx.fillStyle = '#000000';
              for (const box of boxes) {
                ctx.fillRect(box.x * scale, box.y * scale, box.w * scale, box.h * scale);
              }
            },
          });
          const jpeg = await sharp(png)
            .flatten({ background: '#ffffff' })
            .jpeg({ quality: 90 })
            .toBuffer();
          const image = await output.embedJpg(jpeg);
          const replacement = output.addPage([width, height]);
          replacement.drawImage(image, { x: 0, y: 0, width, height });
          redactedPages.push(number);
        }
        await onProgress?.(10 + Math.round((number / pageTotal) * 65));
      },
      { signal }
    );
  } finally {
    await source.close();
  }

  if (redactedPages.length === 0) {
    throw new ProcessingError(
      'NOTHING_TO_REDACT',
      terms.length > 0
        ? 'None of the search terms appear in this PDF, and no areas were marked.'
        : 'Mark at least one area or enter a word to find.'
    );
  }
  stripHiddenContent(output);
  const bytes = Buffer.from(await output.save());

  // Read the result back: nothing may survive on redacted pages, and no term anywhere.
  const check = await openDocument({ bytes, name: input.name });
  try {
    await forEachPage(check, async (page, number) => {
      const { items } = await pageText(check, page);
      const text = items
        .map((item) => item.str)
        .join(' ')
        .toLowerCase();
      const leaked =
        (redactedPages.includes(number) && text.trim() !== '') ||
        terms.some((term) => text.replace(/\s+/g, ' ').includes(term));
      if (leaked) {
        throw new ProcessingError(
          'REDACTION_FAILED',
          'The redaction could not be completed safely, so no file was produced. Please try again.'
        );
      }
    });
  } finally {
    await check.close();
  }
  await onProgress?.(85);

  const filePath = path.join(workDir, 'redacted.pdf');
  await fs.writeFile(filePath, bytes);
  const list = redactedPages.length <= 10 ? redactedPages.join(', ') : `${redactedPages.length}`;
  return {
    engine: 'pdfjs-redact',
    fidelity: {
      gate: 'report',
      notes: [
        `${areas + matches} area${areas + matches === 1 ? '' : 's'} removed` +
          (terms.length
            ? ` (${matches} match${matches === 1 ? '' : 'es'} for your search terms)`
            : '') +
          `, on page${redactedPages.length === 1 ? '' : 's'} ${list}.`,
        'Redacted pages are now pictures, so their text can no longer be selected. Run OCR PDF if you need it searchable again.',
        'Document details, bookmarks, form fields and comments were removed so nothing hidden remains.',
      ],
    },
    outputs: [
      {
        path: filePath,
        name: `${withExtension(input.name, '')}-redacted.pdf`,
        mimeType: 'application/pdf',
        pageCount: pageTotal,
      },
    ],
  };
}

module.exports = { redactPdf, parseTerms, findTerms };
