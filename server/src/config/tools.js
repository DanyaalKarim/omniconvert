/**
 * server/src/config/tools.js
 * Which tools accept uploads today and which file types each accepts
 * (SRS Appendix A, T01/T02/T12 input rows). Tools are added here as they are released.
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
});

const UPLOAD_TOOLS = Object.freeze({
  'merge-pdf': { accepts: ['pdf'] },
  'image-to-pdf': { accepts: ['jpg', 'png', 'webp'] },
  'word-to-pdf': { accepts: ['docx', 'doc', 'odt', 'rtf'] },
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
 * Tools that can run as tasks today: the worker has a processor for each (SRS NFR-SCA-04 queue
 * classes: `light` for pdf-lib/sharp work, `office` for LibreOffice through Gotenberg).
 * `options` lists every option the tool accepts; anything else is refused.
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
});

module.exports = { FILE_TYPES, UPLOAD_TOOLS, TASK_TOOLS };
