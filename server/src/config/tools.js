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

/**
 * Tools that can run as tasks today: the worker has a processor for each (SRS NFR-SCA-04 queue
 * classes: `light` for pdf-lib/sharp work, `office` for LibreOffice/Gotenberg).
 * Image → PDF arrives in Phase 5 and Word → PDF in Phase 5A.
 */
const TASK_TOOLS = Object.freeze({
  'merge-pdf': { queue: 'light', minFiles: 2, tooFewHint: 'Add at least 2 PDFs.' },
});

module.exports = { FILE_TYPES, UPLOAD_TOOLS, TASK_TOOLS };
