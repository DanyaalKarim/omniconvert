/**
 * worker/src/processors/gotenbergTools.js
 * Tools that use the Gotenberg container other than Office → PDF:
 *   T22 PDF → PDF/A (FR-T22-01…02): archival PDF/A-1b, 2b (default) or 3b, made by
 *       LibreOffice inside Gotenberg; the result is checked for the PDF/A identification.
 *   T15 HTML → PDF (FR-T15-01…02): an uploaded HTML page printed by Chromium inside Gotenberg.
 *       Gotenberg's Chromium is started with a deny list for private addresses (see
 *       docker-compose.yml), so a page cannot make it fetch from the internal network.
 */

const fsp = require('fs/promises');
const path = require('path');
const { PDFDocument, PDFName } = require('pdf-lib');
const { ProcessingError } = require('../errors');
const { stamp, withExtension } = require('../naming');
const { oneOrZip } = require('../zipOutputs');
const { convertOne, unavailable, unreadable, RETRY_DELAYS_MS } = require('./officeToPdf');

const PDFA = Object.freeze({ '1b': 'PDF/A-1b', '2b': 'PDF/A-2b', '3b': 'PDF/A-3b' });

/** The PDF/A part and conformance the file declares in its XMP metadata, or null. */
async function declaredPdfa(bytes) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const ref = pdf.catalog.get(PDFName.of('Metadata'));
  const stream = ref && pdf.context.lookup(ref);
  if (!stream?.contents) return null;
  const xml = Buffer.from(stream.contents).toString('utf8');
  const part = xml.match(/pdfaid:part(?:>|=")\s*(\d)/)?.[1];
  const conformance = xml.match(/pdfaid:conformance(?:>|=")\s*([ABUabu])/)?.[1];
  return part ? `${part}${(conformance ?? 'b').toLowerCase()}` : null;
}

/** Margins for HTML → PDF, in inches (Gotenberg's unit). */
const MARGINS = Object.freeze({ none: '0', small: '0.4', normal: '0.8' });
const PAPER = Object.freeze({
  a4: { paperWidth: '8.27', paperHeight: '11.7' },
  letter: { paperWidth: '8.5', paperHeight: '11' },
});

function createGotenbergTools({
  gotenbergUrl,
  fetchImpl = fetch,
  retryDelaysMs = RETRY_DELAYS_MS,
} = {}) {
  const base = gotenbergUrl?.replace(/\/+$/, '');

  async function pdfToPdfa({
    inputs,
    options = {},
    workDir,
    onProgress,
    signal,
    now = new Date(),
  }) {
    if (!base) throw unavailable('PDF/A');
    const level = PDFA[options.conformance] ? options.conformance : '2b';
    const files = [];
    for (const [index, input] of inputs.entries()) {
      const outputPath = path.join(workDir, `pdfa-${index}.pdf`);
      await convertOne({
        gotenbergUrl: base,
        route: '/forms/pdfengines/convert',
        fileName: 'document.pdf',
        input,
        extension: 'pdf',
        fields: { pdfa: PDFA[level] },
        outputPath,
        signal,
        fetchImpl,
        retryDelaysMs,
        noun: 'PDF/A',
      });
      const bytes = await fsp.readFile(outputPath);
      let declared;
      try {
        declared = await declaredPdfa(bytes);
      } catch {
        throw unreadable(input.name);
      }
      if (!declared) {
        throw new ProcessingError(
          'PDFA_NOT_CREATED',
          `"${input.name}" could not be made into ${PDFA[level]}. It may contain content PDF/A does not allow.`
        );
      }
      const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
      files.push({
        path: outputPath,
        name: withExtension(input.name, '.pdf'),
        mimeType: 'application/pdf',
        pageCount: pdf.getPageCount(),
      });
      await onProgress?.(10 + Math.round(((index + 1) / inputs.length) * 75));
    }
    return {
      engine: 'gotenberg-libreoffice',
      fidelity: { gate: 'report', notes: [`Saved as ${PDFA[level]} for long-term archiving.`] },
      outputs: await oneOrZip(files, { workDir, zipName: `omniconvert-pdfa-${stamp(now)}.zip` }),
    };
  }

  async function htmlToPdf({
    inputs,
    options = {},
    workDir,
    onProgress,
    signal,
    now = new Date(),
  }) {
    if (!base) throw unavailable('HTML');
    const fields = {
      ...(PAPER[options.pageSize] ?? PAPER.a4),
      marginTop: MARGINS[options.margin] ?? MARGINS.small,
      marginBottom: MARGINS[options.margin] ?? MARGINS.small,
      marginLeft: MARGINS[options.margin] ?? MARGINS.small,
      marginRight: MARGINS[options.margin] ?? MARGINS.small,
      landscape: options.orientation === 'landscape' ? 'true' : 'false',
      printBackground: 'true',
      skipNetworkIdleEvent: 'false',
    };
    const files = [];
    for (const [index, input] of inputs.entries()) {
      const outputPath = path.join(workDir, `html-${index}.pdf`);
      await convertOne({
        gotenbergUrl: base,
        route: '/forms/chromium/convert/html',
        fileName: 'index.html', // Gotenberg prints the file called index.html
        input,
        extension: 'html',
        fields,
        outputPath,
        signal,
        fetchImpl,
        retryDelaysMs,
        noun: 'HTML',
      });
      let pageCount;
      try {
        pageCount = (await PDFDocument.load(await fsp.readFile(outputPath))).getPageCount();
      } catch {
        throw unreadable(input.name);
      }
      files.push({
        path: outputPath,
        name: withExtension(input.name, '.pdf'),
        mimeType: 'application/pdf',
        pageCount,
      });
      await onProgress?.(10 + Math.round(((index + 1) / inputs.length) * 75));
    }
    return {
      engine: 'gotenberg-chromium',
      outputs: await oneOrZip(files, {
        workDir,
        zipName: `omniconvert-html-to-pdf-${stamp(now)}.zip`,
      }),
    };
  }

  return { pdfToPdfa, htmlToPdf };
}

module.exports = { createGotenbergTools, declaredPdfa, PDFA };
