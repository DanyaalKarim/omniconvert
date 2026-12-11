/**
 * worker/src/processors/officeToPdf.js
 * Office → PDF, Tier A engine (SRS CR-11, CR-12): T12 Word, T13 PowerPoint, T14 Excel.
 * Each document is sent to Gotenberg 8, which converts it with LibreOffice headless inside its
 * own container, on the private network only. Images are kept lossless and bookmarks exported
 * (FR-T12-01). The fidelity gate then compares the PDF with what the document expects
 * (FR-T12-04; slide count for presentations). No JavaScript document parser does the
 * conversion (CR-11 excludes mammoth/docx and similar).
 */

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { ProcessingError } = require('../errors');
const { stamp, withExtension } = require('../naming');
const { oneOrZip } = require('../zipOutputs');
const { inspectDocument, inspectPdf, compare } = require('../fidelity');

/** Gotenberg 8 LibreOffice route fields shared by every kind (https://gotenberg.dev/docs/routes). */
const CONVERSION_FIELDS = Object.freeze({
  losslessImageCompression: 'true', // FR-T12-01: images lossless
  reduceImageResolution: 'false',
  exportBookmarks: 'true',
  exportFormFields: 'true',
  updateIndexes: 'true',
});

/** What differs between Word, Excel and PowerPoint. */
const KINDS = Object.freeze({
  word: {
    noun: 'Word',
    zipLabel: 'word-to-pdf',
    extensions: {
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
      'application/msword': 'doc',
      'application/vnd.oasis.opendocument.text': 'odt',
      'application/rtf': 'rtf',
    },
    fields: () => ({}),
  },
  excel: {
    noun: 'Excel',
    zipLabel: 'excel-to-pdf',
    extensions: {
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
      'application/vnd.ms-excel': 'xls',
      'application/vnd.oasis.opendocument.spreadsheet': 'ods',
    },
    // FR-T14-02: "fit" puts each sheet on one page; "print" keeps the file's own print setup.
    fields: (options) => (options.layout === 'fit-sheet' ? { singlePageSheets: 'true' } : {}),
  },
  powerpoint: {
    noun: 'PowerPoint',
    zipLabel: 'powerpoint-to-pdf',
    extensions: {
      'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
      'application/vnd.ms-powerpoint': 'ppt',
      'application/vnd.oasis.opendocument.presentation': 'odp',
    },
    fields: () => ({}),
  },
});

const RETRY_DELAYS_MS = [2000, 5000]; // engine busy or restarting: two more tries

const unavailable = (noun) =>
  new ProcessingError(
    'OFFICE_ENGINE_UNAVAILABLE',
    `${noun} conversion is temporarily unavailable. Please try again in a few minutes.`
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

/**
 * Sends one document to a Gotenberg route and writes the PDF to `outputPath`. Retries when the
 * engine is busy or restarting; a document it cannot read fails at once.
 */
async function convertOne({
  gotenbergUrl,
  route = '/forms/libreoffice/convert',
  fileName,
  input,
  extension,
  fields,
  outputPath,
  signal,
  fetchImpl,
  retryDelaysMs,
  noun,
}) {
  for (let attempt = 0; ; attempt += 1) {
    const form = new FormData();
    form.append('files', await fs.openAsBlob(input.path), fileName ?? `document.${extension}`);
    for (const [field, value] of Object.entries(fields)) form.append(field, value);

    let response;
    try {
      response = await fetchImpl(`${gotenbergUrl}${route}`, {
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
      throw status >= 500 && status !== 503 ? unreadable(input.name) : unavailable(noun);
    }
    await sleep(retryDelaysMs[attempt], signal);
  }
}

/**
 * @param {'word'|'excel'|'powerpoint'} kind
 * @param {{ gotenbergUrl?: string|null, fetchImpl?: typeof fetch, retryDelaysMs?: number[] }} [settings]
 */
function createOfficeToPdf(
  kind,
  { gotenbergUrl, fetchImpl = fetch, retryDelaysMs = RETRY_DELAYS_MS } = {}
) {
  const spec = KINDS[kind];
  if (!spec) throw new Error(`Unknown Office kind: ${kind}`);

  return async function officeToPdf({
    inputs,
    options = {},
    workDir,
    onProgress,
    signal,
    now = new Date(),
  }) {
    if (!gotenbergUrl) throw unavailable(spec.noun);
    const base = gotenbergUrl.replace(/\/+$/, '');
    const fields = { ...CONVERSION_FIELDS, ...spec.fields(options) };

    const converted = [];
    const documents = [];
    for (const [index, input] of inputs.entries()) {
      const extension = spec.extensions[input.mimeType];
      if (!extension) throw unreadable(input.name);

      const expected = await inspectDocument(input.path, extension, options);
      const outputPath = path.join(workDir, `converted-${index}.pdf`);
      await convertOne({
        gotenbergUrl: base,
        input,
        extension,
        fields,
        outputPath,
        signal,
        fetchImpl,
        retryDelaysMs,
        noun: spec.noun,
      });

      let actual;
      try {
        actual = await inspectPdf(await fsp.readFile(outputPath));
      } catch {
        throw unreadable(input.name); // the engine answered, but not with a usable PDF
      }
      documents.push({ name: input.name, ...compare(expected, actual) });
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
    // Several documents (Premium batch): one ZIP of PDFs.
    const outputs = await oneOrZip(converted, {
      workDir,
      zipName: `omniconvert-${spec.zipLabel}-${stamp(now)}.zip`,
    });
    return { engine: 'gotenberg-libreoffice', fidelity, outputs };
  };
}

module.exports = {
  createOfficeToPdf,
  convertOne,
  unavailable,
  unreadable,
  CONVERSION_FIELDS,
  KINDS,
  RETRY_DELAYS_MS,
};
