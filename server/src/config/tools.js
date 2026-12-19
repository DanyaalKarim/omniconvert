/**
 * server/src/config/tools.js
 * Which tools accept uploads today and which file types each accepts
 * (SRS Appendix A input rows). Tools are added here as they are released:
 *   MVP  T01 Merge, T02 Image → PDF, T12 Word → PDF
 *   v1   T03 Split, T04 Compress, T05 PDF → JPG, T06 Rotate, T07 Protect, T08 Unlock,
 *        T13 PowerPoint → PDF, T14 Excel → PDF   (Phases 11–12)
 *        T09 Organize, T10 Page numbers, T11 Watermark, T15 HTML → PDF, T16 Repair, T17 Crop
 *                                                (Phase 19)
 *   v2   T18–T20 PDF → Office, T21 OCR, T22 PDF/A (Phase 16); T23 Edit, T24 Compare,
 *        T25 Redact, T26 Forms (Phase 17); T27 Scan, T28 Markdown, T29 Workflows (Phase 18)
 */

const { SCHEMAS, MAX_STRUCTURED_BYTES, MAX_EDITS_BYTES } = require('./structured');
const { WORKFLOW_STEPS } = require('./workflows');

const FILE_TYPES = Object.freeze({
  pdf: { extensions: ['.pdf'], mimeType: 'application/pdf', label: 'PDF' },
  jpg: { extensions: ['.jpg', '.jpeg'], mimeType: 'image/jpeg', label: 'JPG' },
  png: { extensions: ['.png'], mimeType: 'image/png', label: 'PNG' },
  webp: { extensions: ['.webp'], mimeType: 'image/webp', label: 'WEBP' },
  docx: {
    extensions: ['.docx'],
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    label: 'DOCX',
  },
  doc: { extensions: ['.doc'], mimeType: 'application/msword', label: 'DOC' },
  odt: {
    extensions: ['.odt'],
    mimeType: 'application/vnd.oasis.opendocument.text',
    label: 'ODT',
  },
  rtf: { extensions: ['.rtf'], mimeType: 'application/rtf', label: 'RTF' },
  xlsx: {
    extensions: ['.xlsx'],
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    label: 'XLSX',
  },
  xls: { extensions: ['.xls'], mimeType: 'application/vnd.ms-excel', label: 'XLS' },
  ods: {
    extensions: ['.ods'],
    mimeType: 'application/vnd.oasis.opendocument.spreadsheet',
    label: 'ODS',
  },
  pptx: {
    extensions: ['.pptx'],
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    label: 'PPTX',
  },
  ppt: { extensions: ['.ppt'], mimeType: 'application/vnd.ms-powerpoint', label: 'PPT' },
  odp: {
    extensions: ['.odp'],
    mimeType: 'application/vnd.oasis.opendocument.presentation',
    label: 'ODP',
  },
  html: { extensions: ['.html', '.htm'], mimeType: 'text/html', label: 'HTML' },
});

const UPLOAD_TOOLS = Object.freeze({
  'merge-pdf': { accepts: ['pdf'] },
  'image-to-pdf': { accepts: ['jpg', 'png', 'webp'] },
  'word-to-pdf': { accepts: ['docx', 'doc', 'odt', 'rtf'] },
  'excel-to-pdf': { accepts: ['xlsx', 'xls', 'ods'] },
  'powerpoint-to-pdf': { accepts: ['pptx', 'ppt', 'odp'] },
  'split-pdf': { accepts: ['pdf'] },
  'compress-pdf': { accepts: ['pdf'] },
  'pdf-to-jpg': { accepts: ['pdf'] },
  'rotate-pdf': { accepts: ['pdf'] },
  'protect-pdf': { accepts: ['pdf'] },
  'unlock-pdf': { accepts: ['pdf'] },
  'organize-pdf': { accepts: ['pdf'] },
  'page-numbers': { accepts: ['pdf'] },
  'watermark-pdf': { accepts: ['pdf'] },
  'html-to-pdf': { accepts: ['html'] },
  'repair-pdf': { accepts: ['pdf'] },
  'crop-pdf': { accepts: ['pdf'] },
  'pdf-to-word': { accepts: ['pdf'] },
  'pdf-to-powerpoint': { accepts: ['pdf'] },
  'pdf-to-excel': { accepts: ['pdf'] },
  'ocr-pdf': { accepts: ['pdf'] },
  'pdf-to-pdfa': { accepts: ['pdf'] },
  'edit-pdf': { accepts: ['pdf'] },
  'compare-pdf': { accepts: ['pdf'] },
  'redact-pdf': { accepts: ['pdf'] },
  'pdf-forms': { accepts: ['pdf'] },
  'scan-to-pdf': { accepts: ['jpg', 'png', 'webp'] },
  'pdf-to-markdown': { accepts: ['pdf'] },
  workflows: { accepts: ['pdf'] },
  'sign-pdf': { accepts: ['pdf'] },
  'ai-summarizer': { accepts: ['pdf'] },
  'translate-pdf': { accepts: ['pdf'] },
});

/** An option the user can choose: one of `values`, `default` when not given. */
const choice = (values, defaultValue, label) =>
  Object.freeze({ type: 'choice', values: Object.freeze(values), default: defaultValue, label });

/**
 * An option set per input file, in the same order as the files (e.g. FR-T02-04 rotate per image).
 * Sent as an array; left out when every file uses the default.
 */
const perFile = (values, defaultValue, label) =>
  Object.freeze({ type: 'perFile', values: Object.freeze(values), default: defaultValue, label });

/**
 * Free text checked against `pattern` (e.g. page ranges). Empty means "not given": `required`
 * options refuse that, unless `requiredWhen` names another option's value that needs it.
 */
const text = ({
  pattern,
  maxLength,
  label,
  hint,
  requiredWhen = null,
  required = false,
  keepSpaces = false,
}) =>
  Object.freeze({
    type: 'text',
    pattern,
    maxLength,
    label,
    hint,
    requiredWhen,
    required,
    keepSpaces,
  });

/** Free text on one line, as typed (watermark text, search terms): no control characters. */
// eslint-disable-next-line no-control-regex -- refusing control characters is the point
const PLAIN_TEXT = /^[^\u0000-\u001f\u007f]*$/;

/**
 * Settings made on the page in the website's editor (`editor` names which one): areas, page
 * order, form answers, workflow steps. Checked against SCHEMAS (config/structured.js).
 */
const structured = ({
  schema,
  label,
  editor,
  required = true,
  sealed = false,
  maxBytes = MAX_STRUCTURED_BYTES,
}) =>
  Object.freeze({
    type: 'structured',
    schema: SCHEMAS[schema],
    label,
    editor,
    required,
    sealed,
    maxBytes,
  });

/**
 * Languages for Translate PDF and AI Summarizer (codes match worker/src/engines/languages.js;
 * a test keeps them in step).
 */
const LANGUAGE_CODES = Object.freeze([
  'en',
  'es',
  'fr',
  'de',
  'it',
  'pt',
  'nl',
  'pl',
  'sv',
  'ru',
  'uk',
  'tr',
  'ar',
  'fa',
  'ur',
  'hi',
  'bn',
  'id',
  'zh',
  'ja',
  'ko',
]);

/**
 * A password or other secret. It is checked like text but never stored with the task: it
 * travels to the worker sealed (AES-256-GCM) inside the queue job, which is deleted as soon as
 * the task ends (SRS NFR-SEC-09; the history table refuses passwords in options anyway).
 */
const secret = ({ minLength, maxLength, label, required }) =>
  Object.freeze({ type: 'secret', minLength, maxLength, label, required });

/** "1-3, 5, 8-" style page ranges: numbers, ranges, and open ranges up to the last page. */
const PAGE_RANGES = /^\s*\d+\s*(-\s*\d*\s*)?(,\s*\d+\s*(-\s*\d*\s*)?)*$/;

/**
 * Tools that can run as tasks today: the worker has a processor for each (SRS NFR-SCA-04 queue
 * classes: `light` for quick qpdf/pdf-lib/sharp work, `heavy` for page rendering and image
 * recompression, `office` for LibreOffice through Gotenberg).
 * `options` lists every option the tool accepts; anything else is refused.
 * `requireChange` names a per-file option where at least one file must differ from the
 * default (Rotate PDF with nothing turned would only copy the files).
 */
const TASK_TOOLS = Object.freeze({
  'merge-pdf': Object.freeze({
    queue: 'light',
    minFiles: 2,
    tooFewHint: 'Add at least 2 PDFs.',
    options: Object.freeze({}),
  }),
  // T02 (FR-T02-01…03, 06): page size and orientation are MVP; margin is the v1 option.
  'image-to-pdf': Object.freeze({
    queue: 'light',
    minFiles: 1,
    tooFewHint: 'Add at least 1 image.',
    options: Object.freeze({
      pageSize: choice(['a4', 'letter', 'fit'], 'a4', 'Page size'),
      orientation: choice(['portrait', 'landscape'], 'portrait', 'Orientation'),
      margin: choice(['none', 'small', 'large'], 'none', 'Margin'),
    }),
    // FR-T02-04: clockwise rotation per image, in degrees.
    fileOptions: Object.freeze({
      rotations: perFile([0, 90, 180, 270], 0, 'Rotation'),
    }),
  }),
  // T12 (CR-12): Tier A engine — Gotenberg 8 / LibreOffice headless. Batches are Premium.
  'word-to-pdf': Object.freeze({
    queue: 'office',
    minFiles: 1,
    tooFewHint: 'Add a Word document.',
    options: Object.freeze({}),
  }),
  // T14 (FR-T14-01…03): same Tier A engine; "fit" puts each sheet on a single page.
  'excel-to-pdf': Object.freeze({
    queue: 'office',
    minFiles: 1,
    tooFewHint: 'Add a spreadsheet.',
    options: Object.freeze({
      layout: choice(['print', 'fit-sheet'], 'print', 'Page layout'),
    }),
  }),
  // T13 (FR-T13-01…03): one slide per page, speaker notes left out.
  'powerpoint-to-pdf': Object.freeze({
    queue: 'office',
    minFiles: 1,
    tooFewHint: 'Add a presentation.',
    options: Object.freeze({}),
  }),
  // T03 (FR-T03-01…05): custom ranges, or every page as its own PDF.
  'split-pdf': Object.freeze({
    queue: 'light',
    minFiles: 1,
    tooFewHint: 'Add a PDF to split.',
    options: Object.freeze({
      mode: choice(['ranges', 'every-page'], 'ranges', 'Split by'),
      ranges: text({
        pattern: PAGE_RANGES,
        maxLength: 200,
        label: 'Page ranges',
        hint: 'Use page numbers and ranges, such as 1-3, 5, 8-.',
        requiredWhen: { option: 'mode', value: 'ranges' },
      }),
      merge: choice(['no', 'yes'], 'no', 'Merge ranges into one PDF'),
    }),
  }),
  // T04 (FR-T04-01…04): three levels; never returns a larger file than it was given.
  'compress-pdf': Object.freeze({
    queue: 'heavy',
    minFiles: 1,
    tooFewHint: 'Add a PDF to compress.',
    options: Object.freeze({
      level: choice(['less', 'recommended', 'extreme'], 'recommended', 'Compression'),
    }),
  }),
  // T05 (FR-T05-01…03): every page as a JPG; several pages arrive as one ZIP.
  'pdf-to-jpg': Object.freeze({
    queue: 'heavy',
    minFiles: 1,
    tooFewHint: 'Add a PDF.',
    options: Object.freeze({
      quality: choice(['normal', 'high'], 'normal', 'Image quality'),
    }),
  }),
  // T06 (FR-T06-01…03): turn each file clockwise; the user's other page settings are kept.
  'rotate-pdf': Object.freeze({
    queue: 'light',
    minFiles: 1,
    tooFewHint: 'Add a PDF to rotate.',
    options: Object.freeze({}),
    fileOptions: Object.freeze({
      rotations: perFile([0, 90, 180, 270], 0, 'Rotation'),
    }),
    requireChange: Object.freeze({
      option: 'rotations',
      message: 'Turn at least one file before rotating.',
    }),
  }),
  // T07 (FR-T07-01…04): AES-256, the strongest standard PDF encryption.
  'protect-pdf': Object.freeze({
    queue: 'light',
    minFiles: 1,
    tooFewHint: 'Add a PDF to protect.',
    options: Object.freeze({
      password: secret({ minLength: 4, maxLength: 128, label: 'Password', required: true }),
    }),
  }),
  // T08 (FR-T08-01…03): removes passwords and restrictions; a password the user knows is
  // needed only when the PDF cannot be opened without one.
  'unlock-pdf': Object.freeze({
    queue: 'light',
    minFiles: 1,
    tooFewHint: 'Add a PDF to unlock.',
    options: Object.freeze({
      password: secret({ minLength: 1, maxLength: 128, label: 'Password', required: false }),
    }),
  }),

  // ---- Phase 19: the remaining v1 tools -------------------------------------------------
  // T09 (FR-T09-01…03): reorder, remove, repeat and turn pages, on a page grid.
  'organize-pdf': Object.freeze({
    queue: 'light',
    minFiles: 1,
    tooFewHint: 'Add a PDF to organize.',
    options: Object.freeze({
      pages: structured({ schema: 'pages', label: 'Page order', editor: 'pages' }),
    }),
  }),
  // T10 (FR-T10-01…03)
  'page-numbers': Object.freeze({
    queue: 'light',
    minFiles: 1,
    tooFewHint: 'Add a PDF.',
    options: Object.freeze({
      position: choice(
        ['bottom-center', 'bottom-right', 'bottom-left', 'top-center', 'top-right', 'top-left'],
        'bottom-center',
        'Position'
      ),
      format: choice(['n', 'page-n', 'n-of-total'], 'n', 'Format'),
      size: choice(['small', 'medium', 'large'], 'medium', 'Size'),
      firstPage: choice(['number', 'skip'], 'number', 'First page'),
      start: text({
        pattern: /^\d{1,5}$/,
        maxLength: 5,
        label: 'Start at',
        hint: 'Use a whole number, such as 1.',
      }),
    }),
  }),
  // T11 (FR-T11-01…03)
  'watermark-pdf': Object.freeze({
    queue: 'light',
    minFiles: 1,
    tooFewHint: 'Add a PDF.',
    options: Object.freeze({
      text: text({
        pattern: PLAIN_TEXT,
        maxLength: 80,
        label: 'Watermark text',
        hint: 'Use up to 80 characters on one line.',
        required: true,
        keepSpaces: true,
      }),
      layout: choice(['center', 'tiled'], 'center', 'Layout'),
      angle: choice(['diagonal', 'horizontal'], 'diagonal', 'Angle'),
      opacity: choice(['light', 'medium', 'strong'], 'medium', 'Strength'),
      colour: choice(['grey', 'red', 'blue'], 'grey', 'Colour'),
    }),
  }),
  // T15 (FR-T15-01…02): an uploaded HTML page, printed by Chromium in Gotenberg.
  'html-to-pdf': Object.freeze({
    queue: 'office',
    minFiles: 1,
    tooFewHint: 'Add an HTML file.',
    options: Object.freeze({
      pageSize: choice(['a4', 'letter'], 'a4', 'Page size'),
      orientation: choice(['portrait', 'landscape'], 'portrait', 'Orientation'),
      margin: choice(['none', 'small', 'normal'], 'small', 'Margin'),
    }),
  }),
  // T16 (FR-T16-01…02)
  'repair-pdf': Object.freeze({
    queue: 'light',
    minFiles: 1,
    tooFewHint: 'Add a damaged PDF.',
    options: Object.freeze({}),
  }),
  // T17 (FR-T17-01…02): the area is drawn on the first page.
  'crop-pdf': Object.freeze({
    queue: 'light',
    minFiles: 1,
    tooFewHint: 'Add a PDF to crop.',
    options: Object.freeze({
      area: structured({ schema: 'area', label: 'Crop area', editor: 'crop' }),
      apply: choice(['all', 'first'], 'all', 'Apply to'),
    }),
  }),

  // ---- Phase 16 ------------------------------------------------------------------------
  // T18–T20 (FR-T18-03): best effort, from the PDF's text layout.
  'pdf-to-word': Object.freeze({
    queue: 'heavy',
    minFiles: 1,
    tooFewHint: 'Add a PDF.',
    options: Object.freeze({
      mode: choice(['editable', 'exact'], 'editable', 'Result'),
    }),
  }),
  'pdf-to-powerpoint': Object.freeze({
    queue: 'heavy',
    minFiles: 1,
    tooFewHint: 'Add a PDF.',
    options: Object.freeze({}),
  }),
  'pdf-to-excel': Object.freeze({
    queue: 'heavy',
    minFiles: 1,
    tooFewHint: 'Add a PDF.',
    options: Object.freeze({
      sheets: choice(['per-page', 'single'], 'per-page', 'Sheets'),
    }),
  }),
  // T21 (FR-T21-01…03): Tesseract, English language data bundled.
  'ocr-pdf': Object.freeze({
    queue: 'heavy',
    minFiles: 1,
    tooFewHint: 'Add a scanned PDF.',
    options: Object.freeze({
      language: choice(['eng'], 'eng', 'Language'),
      pages: choice(['needed', 'all'], 'needed', 'Pages to read'),
    }),
  }),
  // T22 (FR-T22-01…02)
  'pdf-to-pdfa': Object.freeze({
    queue: 'office',
    minFiles: 1,
    tooFewHint: 'Add a PDF.',
    options: Object.freeze({
      conformance: choice(['2b', '1b', '3b'], '2b', 'PDF/A version'),
    }),
  }),

  // ---- Phase 17 ------------------------------------------------------------------------
  // T23 (FR-T23-01…03)
  'edit-pdf': Object.freeze({
    queue: 'light',
    minFiles: 1,
    tooFewHint: 'Add a PDF to edit.',
    options: Object.freeze({
      edits: structured({
        schema: 'edits',
        label: 'Changes',
        editor: 'edit',
        sealed: true,
        maxBytes: MAX_EDITS_BYTES,
      }),
    }),
  }),
  // T24 (FR-T24-01…02): the original first, then the changed version.
  'compare-pdf': Object.freeze({
    queue: 'heavy',
    minFiles: 2,
    tooFewHint: 'Add 2 PDFs: the original and the changed version.',
    options: Object.freeze({}),
  }),
  // T25 (FR-T25-01…03): areas drawn on pages and/or words to find.
  'redact-pdf': Object.freeze({
    queue: 'heavy',
    minFiles: 1,
    tooFewHint: 'Add a PDF to redact.',
    options: Object.freeze({
      regions: structured({
        schema: 'regions',
        label: 'Areas to remove',
        editor: 'redact',
        required: false,
      }),
      terms: text({
        pattern: PLAIN_TEXT,
        maxLength: 1000,
        label: 'Words to find',
        hint: 'Separate words or phrases with commas.',
        keepSpaces: true,
      }),
    }),
    // At least one of the two must be given (checked with the options).
    requireAny: Object.freeze({
      options: Object.freeze(['regions', 'terms']),
      message: 'Mark at least one area or enter a word to find.',
    }),
  }),
  // T26 (FR-T26-01…03)
  'pdf-forms': Object.freeze({
    queue: 'light',
    minFiles: 1,
    tooFewHint: 'Add a PDF form.',
    options: Object.freeze({
      fields: structured({ schema: 'fields', label: 'Answers', editor: 'form' }),
      flatten: choice(['no', 'yes'], 'no', 'Lock the answers'),
    }),
  }),

  // ---- Phase 18 ------------------------------------------------------------------------
  // T27 (FR-T27-01…02): camera photos or gallery images.
  'scan-to-pdf': Object.freeze({
    queue: 'heavy',
    minFiles: 1,
    tooFewHint: 'Add at least 1 photo.',
    options: Object.freeze({
      colour: choice(['color', 'grayscale', 'bw'], 'grayscale', 'Colour'),
      enhance: choice(['auto', 'none'], 'auto', 'Clean up'),
      pageSize: choice(['a4', 'letter', 'fit'], 'a4', 'Page size'),
    }),
  }),
  // T28 (FR-T28-01)
  'pdf-to-markdown': Object.freeze({
    queue: 'heavy',
    minFiles: 1,
    tooFewHint: 'Add a PDF.',
    options: Object.freeze({
      pageBreaks: choice(['no', 'yes'], 'no', 'Mark page breaks'),
    }),
  }),
  // T29 (FR-T29-01…03): steps from WORKFLOW_STEPS, each checked as its own tool's options.
  workflows: Object.freeze({
    queue: 'heavy',
    minFiles: 1,
    tooFewHint: 'Add at least 1 PDF.',
    options: Object.freeze({
      steps: structured({ schema: 'steps', label: 'Steps', editor: 'workflow' }),
    }),
    workflowSteps: WORKFLOW_STEPS,
  }),

  // ---- Future tools, delivered (T30–T32) --------------------------------------------------
  // T30: a visible signature placed on the pages and, by default, a digital (certificate)
  // signature over the whole file.
  'sign-pdf': Object.freeze({
    queue: 'light',
    minFiles: 1,
    tooFewHint: 'Add a PDF to sign.',
    options: Object.freeze({
      signature: structured({
        schema: 'signature',
        label: 'Signature',
        editor: 'sign',
        sealed: true,
      }),
      digital: choice(['yes', 'no'], 'yes', 'Digital signature'),
      name: text({
        pattern: PLAIN_TEXT,
        maxLength: 80,
        label: 'Signer name',
        hint: 'Use up to 80 characters on one line.',
        keepSpaces: true,
      }),
      reason: text({
        pattern: PLAIN_TEXT,
        maxLength: 120,
        label: 'Reason',
        hint: 'Use up to 120 characters on one line.',
        keepSpaces: true,
      }),
    }),
  }),
  // T31: summary and key points; needs an AI service in production (AI_PROVIDER).
  'ai-summarizer': Object.freeze({
    queue: 'heavy',
    minFiles: 1,
    tooFewHint: 'Add a PDF to summarise.',
    options: Object.freeze({
      length: choice(['medium', 'short', 'detailed'], 'medium', 'Length'),
      language: choice(['same', ...LANGUAGE_CODES], 'same', 'Summary language'),
      format: choice(['pdf', 'docx', 'markdown'], 'pdf', 'Format'),
    }),
  }),
  // T32: machine translation (TRANSLATE_PROVIDER) into an editable Word file or a PDF.
  'translate-pdf': Object.freeze({
    queue: 'heavy',
    minFiles: 1,
    tooFewHint: 'Add a PDF to translate.',
    options: Object.freeze({
      language: choice(LANGUAGE_CODES, 'en', 'Translate into'),
      format: choice(['docx', 'pdf'], 'docx', 'Format'),
    }),
  }),
});

/**
 * Hosting without the Office engine (free plan, DEPLOYMENT.md §A): OFFICE_TOOLS_DISABLED=true marks
 * the tools that need Gotenberg as temporarily unavailable instead of letting their tasks fail.
 */
function isToolOffline(slug, env = process.env) {
  return env.OFFICE_TOOLS_DISABLED === 'true' && TASK_TOOLS[slug]?.queue === 'office';
}

module.exports = { FILE_TYPES, UPLOAD_TOOLS, TASK_TOOLS, PAGE_RANGES, isToolOffline };
