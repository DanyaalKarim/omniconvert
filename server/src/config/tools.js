/**
 * server/src/config/tools.js
 * Which tools accept uploads today and which file types each accepts
 * (SRS Appendix A input rows). Tools are added here as they are released:
 *   MVP  T01 Merge, T02 Image → PDF, T12 Word → PDF
 *   v1   T03 Split, T04 Compress, T05 PDF → JPG, T06 Rotate, T07 Protect, T08 Unlock,
 *        T13 PowerPoint → PDF, T14 Excel → PDF   (Phases 11–12)
 */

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
const text = ({ pattern, maxLength, label, hint, requiredWhen = null, required = false }) =>
  Object.freeze({ type: 'text', pattern, maxLength, label, hint, requiredWhen, required });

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
});

module.exports = { FILE_TYPES, UPLOAD_TOOLS, TASK_TOOLS, PAGE_RANGES };
