/**
 * worker/src/processors/pdfToOffice.js
 * PDF → Office, best effort (SRS FR-T18…T20, FR-T18-03 disclaimer):
 *   T18 PDF → Word        "editable": text as headings, paragraphs and lists;
 *                         "exact": every page as a picture, so it looks the same but is not
 *                         editable. Pages without text (scans) are kept as pictures either way.
 *   T19 PDF → PowerPoint  one slide per page, the page as a picture, its text as speaker notes.
 *   T20 PDF → Excel       text lined up into rows and columns, one sheet per page (or one
 *                         sheet for everything); numbers become numbers Excel can add up.
 * Each result carries a short report (`fidelity.notes`) about what could not be kept.
 */

const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');
const PptxGenJS = require('pptxgenjs');
const { ProcessingError } = require('../errors');
const { stamp, withExtension } = require('../naming');
const { oneOrZip } = require('../zipOutputs');
const { openDocument, renderPage, pageText, forEachPage } = require('../engines/pdfjs');
const {
  toLines,
  readingOrder,
  toBlocks,
  toTable,
  documentHeadingSizes,
} = require('../engines/layout');
const { writeDocx, writeXlsx } = require('../engines/ooxml');

const MIME = Object.freeze({
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
});

const IMAGE_DPI = 150;
const JPEG = { quality: 82, mozjpeg: true };

async function pageJpeg(doc, page) {
  const { png } = await renderPage(doc, page, { dpi: IMAGE_DPI });
  return sharp(png).flatten({ background: '#ffffff' }).jpeg(JPEG).toBuffer();
}

/** Reads every page once: its size, lines (in reading order) and whether it has text. */
async function readPages(doc, signal) {
  const pages = [];
  await forEachPage(
    doc,
    async (page, number) => {
      const { items, width, height } = await pageText(doc, page);
      const lines = readingOrder(toLines(items), width);
      pages.push({ number, width, height, lines, hasText: lines.length > 0 });
    },
    { signal }
  );
  return pages;
}

const scannedNote = (numbers) =>
  numbers.length === 0
    ? []
    : [
        `${numbers.length === 1 ? `Page ${numbers[0]} has` : `Pages ${numbers.join(', ')} have`} no text ` +
          'that can be copied (likely scanned), so they were kept as pictures. Run OCR PDF first to make them editable.',
      ];

// ---------------------------------------------------------------------------------------------

async function toWord({ input, options, workDir, index, signal }) {
  const doc = await openDocument(input);
  try {
    const pages = await readPages(doc, signal);
    const exact = options.mode === 'exact';
    const { body, sizes } = documentHeadingSizes(pages.map((p) => p.lines));
    const blocks = [];
    const images = [];
    const scanned = [];
    const first = pages[0];
    const margin = exact ? 0 : 54;

    for (const [pageIndex, info] of pages.entries()) {
      // Each PDF page starts a new Word page (no empty paragraph left behind).
      const startOfPage = blocks.length;
      const markPageStart = () => {
        if (pageIndex > 0 && blocks[startOfPage]) blocks[startOfPage].breakBefore = true;
      };
      if (exact || !info.hasText) {
        if (!info.hasText) scanned.push(info.number);
        const page = await doc.pdf.getPage(info.number);
        try {
          images.push({ name: `page-${info.number}.jpg`, data: await pageJpeg(doc, page) });
        } finally {
          page.cleanup();
        }
        // Fit the picture inside the printable area, keeping its shape.
        const maxW = first.width - margin * 2;
        const maxH = first.height - margin * 2 - 6;
        const fit = Math.min(maxW / info.width, maxH / info.height);
        blocks.push({
          kind: 'image',
          imageIndex: images.length - 1,
          widthPt: info.width * fit,
          heightPt: info.height * fit,
          alt: `Page ${info.number}`,
        });
        markPageStart();
        continue;
      }
      for (const block of toBlocks(info.lines, body, sizes)) {
        blocks.push({
          ...block,
          sizePt: Math.abs(block.size - body) > 1.5 ? Math.min(28, block.size) : null,
        });
      }
      markPageStart();
    }

    const data = await writeDocx({
      blocks,
      images,
      page: { widthPt: first.width, heightPt: first.height, marginPt: margin },
      title: withExtension(input.name, ''),
    });
    const filePath = path.join(workDir, `word-${index}.docx`);
    await fs.writeFile(filePath, data);
    return {
      file: {
        path: filePath,
        name: withExtension(input.name, '.docx'),
        mimeType: MIME.docx,
        pageCount: null,
      },
      notes: exact
        ? ['Every page is a picture, so it looks the same but its text cannot be edited.']
        : scannedNote(scanned),
    };
  } finally {
    await doc.close();
  }
}

async function toExcel({ input, options, workDir, index, signal }) {
  const doc = await openDocument(input);
  try {
    const pages = await readPages(doc, signal);
    const withText = pages.filter((p) => p.hasText);
    if (withText.length === 0) {
      throw new ProcessingError(
        'NO_TEXT_FOUND',
        `"${input.name}" has no text that can be copied (it may be scanned). Run OCR PDF first.`
      );
    }
    const sheets =
      options.sheets === 'single'
        ? [
            {
              name: 'All pages',
              rows: withText.flatMap((p) => [...toTable(p.lines), []]).slice(0, -1),
            },
          ]
        : withText.map((p) => ({ name: `Page ${p.number}`, rows: toTable(p.lines) }));
    const filePath = path.join(workDir, `excel-${index}.xlsx`);
    await fs.writeFile(filePath, await writeXlsx(sheets));
    return {
      file: {
        path: filePath,
        name: withExtension(input.name, '.xlsx'),
        mimeType: MIME.xlsx,
        pageCount: null,
      },
      notes: scannedNote(pages.filter((p) => !p.hasText).map((p) => p.number)),
    };
  } finally {
    await doc.close();
  }
}

async function toPowerPoint({ input, workDir, index, signal }) {
  const doc = await openDocument(input);
  try {
    const pres = new PptxGenJS();
    const firstPage = await doc.pdf.getPage(1);
    const first = firstPage.getViewport({ scale: 1 });
    firstPage.cleanup();
    // Slide size follows the first page (inches); PowerPoint allows up to 56 in.
    const scale = Math.min(1, 56 / (Math.max(first.width, first.height) / 72));
    const slideW = (first.width / 72) * scale;
    const slideH = (first.height / 72) * scale;
    pres.defineLayout({ name: 'PDF', width: slideW, height: slideH });
    pres.layout = 'PDF';
    pres.title = withExtension(input.name, '');

    await forEachPage(
      doc,
      async (page) => {
        const viewport = page.getViewport({ scale: 1 });
        const jpeg = await pageJpeg(doc, page);
        const { items, width } = await pageText(doc, page);
        const notes = readingOrder(toLines(items), width)
          .map((line) => line.text)
          .join('\n');
        const fit = Math.min(slideW / (viewport.width / 72), slideH / (viewport.height / 72));
        const w = (viewport.width / 72) * fit;
        const h = (viewport.height / 72) * fit;
        const slide = pres.addSlide();
        slide.addImage({
          data: `image/jpeg;base64,${jpeg.toString('base64')}`,
          x: (slideW - w) / 2,
          y: (slideH - h) / 2,
          w,
          h,
        });
        if (notes) slide.addNotes(notes);
      },
      { signal }
    );

    const filePath = path.join(workDir, `slides-${index}.pptx`);
    await fs.writeFile(filePath, await pres.write({ outputType: 'nodebuffer' }));
    return {
      file: {
        path: filePath,
        name: withExtension(input.name, '.pptx'),
        mimeType: MIME.pptx,
        pageCount: null,
      },
      notes: ['Each slide shows the page as a picture; the page text is in the speaker notes.'],
    };
  } finally {
    await doc.close();
  }
}

const KINDS = Object.freeze({
  word: { convert: toWord, label: 'pdf-to-word' },
  excel: { convert: toExcel, label: 'pdf-to-excel' },
  powerpoint: { convert: toPowerPoint, label: 'pdf-to-powerpoint' },
});

/** @param {'word'|'excel'|'powerpoint'} kind */
function createPdfToOffice(kind) {
  const spec = KINDS[kind];
  return async function pdfToOffice({
    inputs,
    options = {},
    workDir,
    onProgress,
    signal,
    now = new Date(),
  }) {
    const files = [];
    const notes = [];
    for (const [index, input] of inputs.entries()) {
      const result = await spec.convert({ input, options, workDir, index, signal });
      files.push(result.file);
      for (const note of result.notes)
        notes.push(inputs.length > 1 ? `${input.name}: ${note}` : note);
      await onProgress?.(10 + Math.round(((index + 1) / inputs.length) * 75));
    }
    return {
      engine: 'pdfjs-layout',
      // FR-T18-03: always best effort; the notes say what could not be kept.
      fidelity: { gate: 'best-effort', notes },
      outputs: await oneOrZip(files, {
        workDir,
        zipName: `omniconvert-${spec.label}-${stamp(now)}.zip`,
      }),
    };
  };
}

module.exports = { createPdfToOffice, MIME };
