/**
 * worker/src/processors/wordToPdf.js
 * T12 Word to PDF — Tier A engine (SRS CR-11, CR-12, FR-T12-01…04, 07).
 * The document is sent to Gotenberg 8, which converts it with LibreOffice headless inside its
 * own container, on the private network only. Images are kept lossless and bookmarks exported
 * (FR-T12-01). The fidelity gate then compares the PDF with what the document expects.
 * No JavaScript document parser does the conversion (CR-11 excludes mammoth/docx).
 */

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const JSZip = require('jszip');
const { ProcessingError } = require('../errors');
const { stamp, withExtension } = require('../naming');
const { inspectDocument, inspectPdf, compare } = require('../fidelity');

const EXTENSION_FOR_MIME = Object.freeze({
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/msword': 'doc',
  'application/vnd.oasis.opendocument.text': 'odt',
  'application/rtf': 'rtf',
});

/** Gotenberg 8 LibreOffice route fields (https://gotenberg.dev/docs/routes). */
const CONVERSION_FIELDS = Object.freeze({
  losslessImageCompression: 'true', // FR-T12-01: images lossless
  reduceImageResolution: 'false',
  exportBookmarks: 'true',
  exportFormFields: 'true',
  updateIndexes: 'true',
});

const RETRY_DELAYS_MS = [2000, 5000]; // engine busy or restarting: two more tries

const unavailable = () =>
  new ProcessingError(
    'OFFICE_ENGINE_UNAVAILABLE',
    'Word conversion is temporarily unavailable. Please try again in a few minutes.'
  );

const unreadable = (name) =>
  new ProcessingError(
    'DOCUMENT_UNREADABLE',
    `"${name}" could not be converted. It may be password-protected or damaged.`
  );

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });
}

/** Sends one document to Gotenberg and writes the PDF to `outputPath`. */
async function convertOne({
  gotenbergUrl,
  input,
  extension,
  outputPath,
  signal,
  fetchImpl,
  retryDelaysMs,
}) {
  for (let attempt = 0; ; attempt += 1) {
    const form = new FormData();
    form.append('files', await fs.openAsBlob(input.path), `document.${extension}`);
    for (const [field, value] of Object.entries(CONVERSION_FIELDS)) form.append(field, value);

    let response;
    try {
      response = await fetchImpl(`${gotenbergUrl}/forms/libreoffice/convert`, {
        method: 'POST',
        body: form,
        signal,
      });
    } catch (err) {
      if (signal?.aborted) throw err; // the engine's time limit handles this
      response = null; // connection refused / reset: treat as busy
    }

    if (response?.ok) {
      await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(outputPath));
      return;
    }
    const status = response?.status ?? 0;
    await response?.body?.cancel().catch(() => {});
    // 400: LibreOffice could not read the file. 4xx in general: nothing a retry would fix.
    if (status >= 400 && status < 500 && status !== 429) throw unreadable(input.name);
    if (attempt >= retryDelaysMs.length) {
      throw status >= 500 && status !== 503 ? unreadable(input.name) : unavailable();
    }
    await sleep(retryDelaysMs[attempt], signal);
  }
}

function createWordToPdf({
  gotenbergUrl,
  fetchImpl = fetch,
  retryDelaysMs = RETRY_DELAYS_MS,
} = {}) {
  return async function wordToPdf({ inputs, workDir, onProgress, signal, now = new Date() }) {
    if (!gotenbergUrl) throw unavailable();
    const base = gotenbergUrl.replace(/\/+$/, '');

    const converted = [];
    const documents = [];
    for (const [index, input] of inputs.entries()) {
      const extension = EXTENSION_FOR_MIME[input.mimeType];
      if (!extension) throw unreadable(input.name);

      const expected = await inspectDocument(input.path, extension);
      const outputPath = path.join(workDir, `converted-${index}.pdf`);
      await convertOne({
        gotenbergUrl: base,
        input,
        extension,
        outputPath,
        signal,
        fetchImpl,
        retryDelaysMs,
      });

      let actual;
      try {
        actual = await inspectPdf(await fsp.readFile(outputPath));
      } catch {
        throw unreadable(input.name); // the engine answered, but not with a usable PDF
      }
      const result = compare(expected, actual);
      documents.push({ name: input.name, ...result });
      converted.push({
        path: outputPath,
        name: withExtension(input.name, '.pdf'),
        mimeType: 'application/pdf',
        pageCount: actual.pageCount,
      });
      await onProgress?.(10 + Math.round(((index + 1) / inputs.length) * 75));
    }

    const fidelity = {
      gate: documents.some((doc) => doc.gate === 'warn') ? 'warn' : 'pass',
      documents,
      fontsSubstituted: documents.flatMap((doc) => doc.fontsSubstituted),
    };

    if (converted.length === 1) {
      return { engine: 'gotenberg-libreoffice', fidelity, outputs: converted };
    }

    // Several documents (Premium batch): one ZIP of PDFs, as T12 specifies.
    const zip = new JSZip();
    const used = new Set();
    for (const file of converted) {
      let name = file.name;
      for (let n = 2; used.has(name.toLowerCase()); n += 1)
        name = withExtension(file.name, ` (${n}).pdf`);
      used.add(name.toLowerCase());
      zip.file(name, fs.createReadStream(file.path), { compression: 'STORE' });
    }
    const zipPath = path.join(workDir, 'converted.zip');
    await pipeline(
      zip.generateNodeStream({ type: 'nodebuffer', streamFiles: true }),
      fs.createWriteStream(zipPath)
    );
    return {
      engine: 'gotenberg-libreoffice',
      fidelity,
      outputs: [
        {
          path: zipPath,
          name: `omniconvert-word-to-pdf-${stamp(now)}.zip`,
          mimeType: 'application/zip',
          pageCount: null,
        },
      ],
    };
  };
}

module.exports = { createWordToPdf, CONVERSION_FIELDS, EXTENSION_FOR_MIME };
