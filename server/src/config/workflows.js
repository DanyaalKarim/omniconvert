/**
 * server/src/config/workflows.js
 * Which tools may be a step in a workflow (T29), and where. Steps in the middle must turn a PDF
 * into a PDF; tools that give other files (JPG, Word, ZIP of parts…) may only be the last step.
 * Merge joins all files into one, so it may only be the first step. Tools that need a password,
 * or settings drawn on a particular document, are not offered.
 */

const WORKFLOW_STEPS = Object.freeze({
  'merge-pdf': Object.freeze({ position: 'first' }),
  'compress-pdf': Object.freeze({ position: 'any' }),
  'page-numbers': Object.freeze({ position: 'any' }),
  'watermark-pdf': Object.freeze({ position: 'any' }),
  'repair-pdf': Object.freeze({ position: 'any' }),
  'ocr-pdf': Object.freeze({ position: 'any' }),
  'pdf-to-pdfa': Object.freeze({ position: 'any' }),
  'split-pdf': Object.freeze({ position: 'last' }),
  'pdf-to-jpg': Object.freeze({ position: 'last' }),
  'pdf-to-word': Object.freeze({ position: 'last' }),
  'pdf-to-excel': Object.freeze({ position: 'last' }),
  'pdf-to-powerpoint': Object.freeze({ position: 'last' }),
  'pdf-to-markdown': Object.freeze({ position: 'last' }),
});

module.exports = { WORKFLOW_STEPS };
