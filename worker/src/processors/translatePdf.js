/**
 * worker/src/processors/translatePdf.js
 * T32 Translate PDF: the document's text, translated, as an editable Word document, or as a PDF
 * made from that document by the Office engine (Gotenberg), which has fonts for Arabic, Urdu,
 * Chinese and the rest.
 *
 * Layout is simplified (best effort): headings, paragraphs, lists and tables are kept in
 * reading order, one PDF page per page; pictures are not included. Repeated texts are sent
 * once; texts with no letters (numbers, dates) are kept as they are.
 */

const fs = require('fs/promises');
const path = require('path');
const { ProcessingError } = require('../errors');
const { stamp, withExtension } = require('../naming');
const { oneOrZip } = require('../zipOutputs');
const { readDocument, scannedNote } = require('../engines/documentText');
const { createTranslator } = require('../engines/translate');
const { LANGUAGES } = require('../engines/languages');
const { writeDocx } = require('../engines/ooxml');
const { convertOne, unavailable, RETRY_DELAYS_MS } = require('./officeToPdf');

/** Characters per task at most: about 100 pages of dense text. */
const MAX_CHARACTERS = 300_000;
const HAS_LETTERS = /\p{L}/u;

function collectTexts(pages) {
  const unique = new Set();
  for (const page of pages) {
    for (const block of page.blocks) {
      const texts = block.kind === 'table' ? block.rows.flat() : [block.text];
      for (const text of texts) {
        if (text && HAS_LETTERS.test(text)) unique.add(text.trim());
      }
    }
  }
  return [...unique].filter(Boolean);
}

function translatedBlocks(pages, lookup) {
  const swap = (text) => (text && lookup.has(text.trim()) ? lookup.get(text.trim()) : text);
  const blocks = [];
  for (const [index, page] of pages.entries()) {
    page.blocks.forEach((block, position) => {
      blocks.push({
        ...block,
        text: block.kind === 'table' ? undefined : swap(block.text),
        rows: block.kind === 'table' ? block.rows.map((row) => row.map(swap)) : undefined,
        breakBefore: index > 0 && position === 0,
      });
    });
  }
  return blocks;
}

/**
 * @param {{ provider?: string|null, apiKey?: string|null, gotenbergUrl?: string|null,
 *   fetchImpl?: typeof fetch, retryDelayMs?: number, retryDelaysMs?: number[] }} settings
 */
function createTranslatePdf(settings = {}) {
  const translator = createTranslator(settings);
  // The Office engine's own fetch carries its key; the translation service never sees it.
  const office = settings.office ?? settings;
  const gotenbergUrl = office.gotenbergUrl?.replace(/\/+$/, '') || null;
  const fetchImpl = office.fetchImpl ?? fetch;

  return async function translatePdf({
    inputs,
    options = {},
    workDir,
    onProgress,
    signal,
    now = new Date(),
  }) {
    const language = options.language;
    const target = LANGUAGES[language];
    if (!target) {
      throw new ProcessingError('LANGUAGE_UNSUPPORTED', 'Choose the language to translate into.');
    }
    const format = options.format === 'pdf' ? 'pdf' : 'docx';
    if (format === 'pdf' && !gotenbergUrl) throw unavailable('Translated PDF');

    const notes = [];
    const files = [];
    let characters = 0;
    for (const [index, input] of inputs.entries()) {
      const { pages, scanned } = await readDocument(input, signal);
      notes.push(...scannedNote(scanned));
      const texts = collectTexts(pages);
      characters += texts.reduce((sum, text) => sum + text.length, 0);
      if (characters > MAX_CHARACTERS) {
        throw new ProcessingError(
          'TEXT_TOO_LONG',
          'This is more text than one translation can handle (about 100 dense pages). Split the PDF and translate the parts.'
        );
      }
      const translated = await translator.translate(texts, language, {
        signal,
        onBatch: (done, total) =>
          onProgress?.(10 + Math.round(((index + done / total) / inputs.length) * 70)),
      });
      const lookup = new Map(texts.map((text, i) => [text, translated[i]]));
      const first = pages[0];
      const docx = await writeDocx({
        blocks: translatedBlocks(pages, lookup),
        page: { widthPt: first.width, heightPt: first.height, marginPt: 54 },
        title: withExtension(input.name, ''),
      });
      const docxPath = path.join(workDir, `translated-${index}.docx`);
      await fs.writeFile(docxPath, docx);
      const suffix = `-${language}`;

      if (format === 'docx') {
        files.push({
          path: docxPath,
          name: withExtension(input.name, `${suffix}.docx`),
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          pageCount: null,
        });
      } else {
        const pdfPath = path.join(workDir, `translated-${index}.pdf`);
        await convertOne({
          gotenbergUrl,
          fileName: 'document.docx',
          input: { path: docxPath, name: input.name },
          extension: 'docx',
          fields: {},
          outputPath: pdfPath,
          signal,
          fetchImpl,
          retryDelaysMs: office.retryDelaysMs ?? RETRY_DELAYS_MS,
          noun: 'Translated PDF',
        });
        files.push({
          path: pdfPath,
          name: withExtension(input.name, `${suffix}.pdf`),
          mimeType: 'application/pdf',
          pageCount: null,
        });
      }
    }
    await onProgress?.(90);
    notes.unshift(
      `Translated into ${target.name} by machine translation (${translator.provider === 'deepl' ? 'DeepL' : 'Google'}). Text, headings, lists and tables are kept; pictures and exact positions are not.`
    );
    return {
      engine: `translate-${translator.provider}`,
      fidelity: { gate: 'best-effort', notes },
      outputs: await oneOrZip(files, {
        workDir,
        zipName: `omniconvert-translated-${language}-${stamp(now)}.zip`,
      }),
    };
  };
}

module.exports = { createTranslatePdf, collectTexts, translatedBlocks, MAX_CHARACTERS };
