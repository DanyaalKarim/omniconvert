/**
 * worker/src/processors/pdfToMarkdown.js
 * T28 PDF → Markdown (SRS FR-T28-01): the text of a PDF as a Markdown file — headings (#, ##,
 * ###), paragraphs, bullet and numbered lists, and tables — ready for notes apps, wikis and AI
 * tools. Uses the same layout reading as PDF → Word. Pictures are not included.
 */

const fs = require('fs/promises');
const path = require('path');
const { ProcessingError } = require('../errors');
const { stamp, withExtension } = require('../naming');
const { oneOrZip } = require('../zipOutputs');
const { openDocument, pageText, forEachPage } = require('../engines/pdfjs');
const { toLines, readingOrder, toBlocks, documentHeadingSizes } = require('../engines/layout');

/** Characters that would otherwise start Markdown formatting by accident. */
const escapeInline = (text) => text.replace(/([\\`*_[\]<>|])/g, '\\$1');
const escapeStart = (text) => text.replace(/^(#{1,6}\s|[-+]\s|\d+[.)]\s|>)/, '\\$1');

function blockToMarkdown(block) {
  switch (block.kind) {
    case 'heading':
      return `${'#'.repeat(block.level)} ${escapeInline(block.text)}`;
    case 'list':
      return block.ordered ? escapeInline(block.text) : `- ${escapeInline(block.text)}`;
    case 'table': {
      const columns = Math.max(...block.rows.map((row) => row.length));
      const cell = (value) => escapeInline(value ?? '').trim() || ' ';
      const rows = block.rows.map(
        (row) => `| ${Array.from({ length: columns }, (_, i) => cell(row[i])).join(' | ')} |`
      );
      rows.splice(1, 0, `| ${Array(columns).fill('---').join(' | ')} |`);
      return rows.join('\n');
    }
    default:
      return escapeStart(escapeInline(block.text));
  }
}

async function convert(input, options, signal) {
  const doc = await openDocument(input);
  try {
    const pages = [];
    await forEachPage(
      doc,
      async (page) => {
        const { items, width } = await pageText(doc, page);
        pages.push(readingOrder(toLines(items), width));
      },
      { signal }
    );
    if (pages.every((lines) => lines.length === 0)) {
      throw new ProcessingError(
        'NO_TEXT_FOUND',
        `"${input.name}" has no text that can be copied (it may be scanned). Run OCR PDF first.`
      );
    }
    const { body, sizes } = documentHeadingSizes(pages);
    const sections = pages.map((lines) =>
      toBlocks(lines, body, sizes).map(blockToMarkdown).join('\n\n')
    );
    const separator = options.pageBreaks === 'yes' ? '\n\n---\n\n' : '\n\n';
    return `${sections.filter(Boolean).join(separator).trim()}\n`;
  } finally {
    await doc.close();
  }
}

async function pdfToMarkdown({
  inputs,
  options = {},
  workDir,
  onProgress,
  signal,
  now = new Date(),
}) {
  const files = [];
  for (const [index, input] of inputs.entries()) {
    const markdown = await convert(input, options, signal);
    const filePath = path.join(workDir, `markdown-${index}.md`);
    await fs.writeFile(filePath, markdown, 'utf8');
    files.push({
      path: filePath,
      name: withExtension(input.name, '.md'),
      mimeType: 'text/markdown',
      pageCount: null,
    });
    await onProgress?.(10 + Math.round(((index + 1) / inputs.length) * 75));
  }
  return {
    engine: 'pdfjs-layout',
    fidelity: {
      gate: 'best-effort',
      notes: ['Pictures are not included; headings and tables are detected from the layout.'],
    },
    outputs: await oneOrZip(files, { workDir, zipName: `omniconvert-markdown-${stamp(now)}.zip` }),
  };
}

module.exports = { pdfToMarkdown, blockToMarkdown };
