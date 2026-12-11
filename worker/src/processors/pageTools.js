/**
 * worker/src/processors/pageTools.js
 * Page tools, with pdf-lib and qpdf (SRS v1 tools):
 *   T09 Organize PDF   new page order, pages removed or repeated, each page turned
 *   T10 Page numbers   "1", "Page 1" or "1 of 9" in one of six places, optionally not on page 1
 *   T11 Watermark      text across the middle or tiled over the page, faint or strong
 *   T16 Repair PDF     qpdf rebuilds a damaged file's structure; pdf-lib as a second try
 *   T17 Crop PDF       an area drawn on the page, applied to every page or the first only
 * Positions follow the page as it is shown (rotation applied) — see pageGeometry.js.
 */

const fs = require('fs/promises');
const path = require('path');
const { PDFDocument, StandardFonts, degrees, rgb } = require('pdf-lib');
const { ProcessingError } = require('../errors');
const { withExtension } = require('../naming');
const { runQpdf, succeeded } = require('../engines/qpdf');
const { loadPdf } = require('./editPdf');
const { IN, OUT } = require('./pdfFile');
const { geometry, toUser, rectToUser, fractionToShown, textOrigin } = require('../pageGeometry');

const pdfOutput = (filePath, input, pageCount, suffix = '') => ({
  path: filePath,
  name: `${withExtension(input.name, '')}${suffix}.pdf`,
  mimeType: 'application/pdf',
  pageCount,
});

// T09 -----------------------------------------------------------------------------------------

async function organizePdf({ inputs, options = {}, workDir, onProgress }) {
  const input = inputs[0];
  const source = await loadPdf(input);
  const total = source.getPageCount();
  const order = Array.isArray(options.pages) ? options.pages : [];
  const outside = order.find((entry) => entry.source > total);
  if (outside) {
    throw new ProcessingError(
      'PAGE_OUT_OF_RANGE',
      `This PDF has ${total} page${total === 1 ? '' : 's'}; page ${outside.source} was asked for.`
    );
  }
  const result = await PDFDocument.create();
  const copies = await result.copyPages(
    source,
    order.map((entry) => entry.source - 1)
  );
  copies.forEach((page, index) => {
    const turn = order[index].rotate ?? 0;
    if (turn) page.setRotation(degrees((page.getRotation().angle + turn) % 360));
    result.addPage(page);
  });
  await onProgress?.(80);
  const filePath = path.join(workDir, 'organized.pdf');
  await fs.writeFile(filePath, await result.save());
  const removed = total - new Set(order.map((entry) => entry.source)).size;
  return {
    engine: 'pdf-lib',
    fidelity: {
      gate: 'report',
      notes: [
        `${order.length} page${order.length === 1 ? '' : 's'} in the new file` +
          (removed > 0 ? `, ${removed} removed.` : '.'),
      ],
    },
    outputs: [pdfOutput(filePath, input, order.length)],
  };
}

// T10 -----------------------------------------------------------------------------------------

const NUMBER_SIZES = Object.freeze({ small: 9, medium: 11, large: 14 });
const MARGIN = 28; // points from the page edge (about 1 cm)

function numberText(format, n, total) {
  if (format === 'page-n') return `Page ${n}`;
  if (format === 'n-of-total') return `${n} of ${total}`;
  return String(n);
}

async function pageNumbers({ inputs, options = {}, workDir, onProgress }) {
  const input = inputs[0];
  const pdf = await loadPdf(input);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const size = NUMBER_SIZES[options.size] ?? NUMBER_SIZES.medium;
  const [vertical, horizontal] = (options.position ?? 'bottom-center').split('-');
  const start = Number.parseInt(options.start ?? '1', 10) || 1;
  const pages = pdf.getPages();
  const skipFirst = options.firstPage === 'skip';
  const numbered = pages.length - (skipFirst ? 1 : 0);

  pages.forEach((page, index) => {
    if (skipFirst && index === 0) return;
    const n = start + index - (skipFirst ? 1 : 0);
    const text = numberText(options.format, n, start + numbered - 1);
    const g = geometry(page);
    const width = font.widthOfTextAtSize(text, size);
    const x =
      horizontal === 'left'
        ? MARGIN
        : horizontal === 'right'
          ? g.width - MARGIN - width
          : (g.width - width) / 2;
    const baseline = vertical === 'top' ? MARGIN + size : g.height - MARGIN;
    const origin = textOrigin(g, x, baseline);
    page.drawText(text, {
      x: origin.x,
      y: origin.y,
      size,
      font,
      color: rgb(0.2, 0.2, 0.25),
      rotate: origin.rotate,
    });
  });
  await onProgress?.(80);
  const filePath = path.join(workDir, 'numbered.pdf');
  await fs.writeFile(filePath, await pdf.save());
  return { engine: 'pdf-lib', outputs: [pdfOutput(filePath, input, pages.length)] };
}

// T11 -----------------------------------------------------------------------------------------

const OPACITY = Object.freeze({ light: 0.15, medium: 0.3, strong: 0.5 });
const COLOURS = Object.freeze({
  grey: rgb(0.45, 0.45, 0.5),
  red: rgb(0.8, 0.1, 0.1),
  blue: rgb(0.15, 0.3, 0.8),
});

/** Draws `text` centred on a point as shown, turned `angle` degrees (counter-clockwise). */
function stamp(page, g, { text, font, size, angle, cx, cy, color, opacity }) {
  const width = font.widthOfTextAtSize(text, size);
  const rad = (angle * Math.PI) / 180;
  const along = { x: Math.cos(rad), y: -Math.sin(rad) }; // as shown, y grows downward
  const down = { x: Math.sin(rad), y: Math.cos(rad) };
  const startX = cx - (width / 2) * along.x + size * 0.35 * down.x;
  const startY = cy - (width / 2) * along.y + size * 0.35 * down.y;
  const point = toUser(g, startX, startY);
  page.drawText(text, {
    x: point.x,
    y: point.y,
    size,
    font,
    color,
    opacity,
    rotate: degrees(g.rotation + angle),
  });
}

async function watermarkPdf({ inputs, options = {}, workDir, onProgress }) {
  const input = inputs[0];
  const pdf = await loadPdf(input);
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  const supported = new Set(font.getCharacterSet());
  const text = [...String(options.text ?? '')]
    .filter((ch) => supported.has(ch.codePointAt(0)))
    .join('')
    .trim();
  if (!text) {
    throw new ProcessingError(
      'WATERMARK_TEXT_INVALID',
      'The watermark text uses characters the built-in fonts cannot draw. Use Latin letters, numbers or symbols.'
    );
  }
  const angle = options.angle === 'horizontal' ? 0 : 45;
  const color = COLOURS[options.colour] ?? COLOURS.grey;
  const opacity = OPACITY[options.opacity] ?? OPACITY.medium;

  for (const page of pdf.getPages()) {
    const g = geometry(page);
    if (options.layout === 'tiled') {
      const size = Math.max(14, Math.min(g.width, g.height) / 16);
      const step = font.widthOfTextAtSize(text, size) * 0.8 + size * 4;
      for (let cy = step / 2; cy < g.height + step; cy += step * 0.6) {
        for (let cx = -step / 2; cx < g.width + step; cx += step) {
          stamp(page, g, { text, font, size, angle, cx, cy, color, opacity });
        }
      }
    } else {
      // The longest line that stays on the page at this angle, with a margin.
      const rad = (angle * Math.PI) / 180;
      const fitWidth = Math.cos(rad) > 0.01 ? g.width / Math.cos(rad) : Infinity;
      const fitHeight = Math.sin(rad) > 0.01 ? g.height / Math.sin(rad) : Infinity;
      const length = 0.75 * Math.min(fitWidth, fitHeight);
      const size = Math.min(140, length / Math.max(1, font.widthOfTextAtSize(text, 1)));
      stamp(page, g, {
        text,
        font,
        size,
        angle,
        cx: g.width / 2,
        cy: g.height / 2,
        color,
        opacity,
      });
    }
  }
  await onProgress?.(80);
  const filePath = path.join(workDir, 'watermarked.pdf');
  await fs.writeFile(filePath, await pdf.save());
  return { engine: 'pdf-lib', outputs: [pdfOutput(filePath, input, pdf.getPageCount())] };
}

// T16 -----------------------------------------------------------------------------------------

async function repairPdf({ inputs, workDir, onProgress }) {
  const input = inputs[0];
  const bytes = await fs.readFile(input.path);
  const filePath = path.join(workDir, 'repaired.pdf');
  const notes = [];
  let output = null;

  const rebuilt = await runQpdf([IN, OUT], { files: { [IN]: bytes }, read: [OUT] });
  if (succeeded(rebuilt.code) && rebuilt.outputs[OUT]) {
    output = rebuilt.outputs[OUT];
    const fixed = rebuilt.messages.filter((m) => /warning|damaged|recover/i.test(m)).length;
    notes.push(
      fixed > 0
        ? `The file's structure was rebuilt (${fixed} problem${fixed === 1 ? '' : 's'} fixed).`
        : 'No damage was found; the file was rebuilt cleanly.'
    );
  } else if (rebuilt.messages.some((m) => /password/i.test(m))) {
    throw new ProcessingError(
      'PDF_ENCRYPTED',
      `"${input.name}" is password-protected. Unlock it first, then try again.`
    );
  } else {
    // Second try: pdf-lib reads what it can and writes a fresh file.
    try {
      const pdf = await PDFDocument.load(bytes, {
        throwOnInvalidObject: false,
        updateMetadata: false,
      });
      if (pdf.getPageCount() > 0) {
        output = Buffer.from(await pdf.save());
        notes.push('The file was badly damaged; the pages that could be read were saved.');
      }
    } catch {
      /* fall through */
    }
  }
  if (!output) {
    throw new ProcessingError(
      'PDF_UNREPAIRABLE',
      `"${input.name}" is too damaged to repair. If you have the original document, save it as PDF again.`
    );
  }
  await onProgress?.(80);
  await fs.writeFile(filePath, output);
  const pageCount = (await PDFDocument.load(output, { updateMetadata: false })).getPageCount();
  return {
    engine: 'qpdf',
    fidelity: { gate: 'report', notes },
    outputs: [pdfOutput(filePath, input, pageCount)],
  };
}

// T17 -----------------------------------------------------------------------------------------

async function cropPdf({ inputs, options = {}, workDir, onProgress }) {
  const input = inputs[0];
  const pdf = await loadPdf(input);
  const area = options.area;
  const pages = pdf.getPages();
  const targets = options.apply === 'first' ? pages.slice(0, 1) : pages;
  for (const page of targets) {
    const g = geometry(page);
    const box = rectToUser(g, fractionToShown(g, area));
    page.setCropBox(box.x, box.y, box.width, box.height);
    page.setTrimBox(box.x, box.y, box.width, box.height);
  }
  await onProgress?.(80);
  const filePath = path.join(workDir, 'cropped.pdf');
  await fs.writeFile(filePath, await pdf.save());
  return {
    engine: 'pdf-lib',
    fidelity: {
      gate: 'report',
      notes: [
        targets.length === 1 && pages.length > 1
          ? 'Only the first page was cropped.'
          : `${targets.length} page${targets.length === 1 ? '' : 's'} cropped.`,
        'Cropping hides the area outside the box; the content is still in the file. Use Redact PDF to remove it.',
      ],
    },
    outputs: [pdfOutput(filePath, input, pages.length)],
  };
}

module.exports = { organizePdf, pageNumbers, watermarkPdf, repairPdf, cropPdf, numberText };
