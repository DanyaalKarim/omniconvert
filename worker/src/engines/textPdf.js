/**
 * worker/src/engines/textPdf.js
 * A simple, clean A4 PDF from text blocks (title, headings, paragraphs, bullet points), used for
 * AI Summarizer's PDF result. It uses the standard PDF fonts, which cover Western European
 * languages; `canWrite` tells the caller when the text needs another format (Word) instead.
 */

const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

const PAGE = { width: 595.28, height: 841.89, margin: 60 };
const INK = rgb(0.11, 0.11, 0.16);
const MUTED = rgb(0.42, 0.42, 0.5);
const ACCENT = rgb(0.31, 0.27, 0.9);

async function fonts(pdf) {
  return {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
  };
}

/** True when every character can be written with the standard fonts. */
async function canWrite(texts) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const supported = new Set(font.getCharacterSet());
  return texts.every((text) =>
    [...text].every((ch) => ch === '\n' || ch === '\t' || supported.has(ch.codePointAt(0)))
  );
}

function wrap(text, font, size, width) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width || !line) {
        line = next;
      } else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

/**
 * @param {{ kind: 'title'|'subtitle'|'heading'|'paragraph'|'bullet', text: string }[]} blocks
 * @returns {Promise<{ bytes: Uint8Array, pageCount: number }>}
 */
async function writeTextPdf(blocks, { title = '' } = {}) {
  const pdf = await PDFDocument.create();
  if (title) pdf.setTitle(title);
  pdf.setProducer('OmniConvert');
  const { regular, bold } = await fonts(pdf);
  const width = PAGE.width - PAGE.margin * 2;
  let page = pdf.addPage([PAGE.width, PAGE.height]);
  let y = PAGE.height - PAGE.margin;

  const style = {
    title: { font: bold, size: 22, color: INK, before: 0, after: 6, leading: 1.2 },
    subtitle: { font: regular, size: 10, color: MUTED, before: 0, after: 18, leading: 1.3 },
    heading: { font: bold, size: 13, color: ACCENT, before: 14, after: 6, leading: 1.3 },
    paragraph: { font: regular, size: 11, color: INK, before: 0, after: 8, leading: 1.45 },
    bullet: { font: regular, size: 11, color: INK, before: 0, after: 5, leading: 1.45 },
  };

  for (const block of blocks) {
    const s = style[block.kind] ?? style.paragraph;
    const indent = block.kind === 'bullet' ? 16 : 0;
    const lines = wrap(block.text, s.font, s.size, width - indent);
    y -= s.before;
    lines.forEach((line, index) => {
      const step = s.size * s.leading;
      if (y - step < PAGE.margin) {
        page = pdf.addPage([PAGE.width, PAGE.height]);
        y = PAGE.height - PAGE.margin;
      }
      y -= step;
      if (block.kind === 'bullet' && index === 0) {
        page.drawCircle({ x: PAGE.margin + 5, y: y + s.size * 0.32, size: 2.2, color: ACCENT });
      }
      if (line) {
        page.drawText(line, {
          x: PAGE.margin + indent,
          y,
          size: s.size,
          font: s.font,
          color: s.color,
        });
      }
    });
    y -= s.after;
  }
  return { bytes: await pdf.save(), pageCount: pdf.getPageCount() };
}

module.exports = { writeTextPdf, canWrite };
