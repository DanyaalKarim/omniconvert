/**
 * worker/src/processors/wordToPdf.js
 * T12 Word to PDF (SRS CR-11, CR-12, FR-T12-01…04, 07): the Word kind of the shared Office
 * converter (officeToPdf.js), kept under its own name for callers and tests.
 */

const { createOfficeToPdf, CONVERSION_FIELDS, KINDS } = require('./officeToPdf');

const createWordToPdf = (settings) => createOfficeToPdf('word', settings);
const EXTENSION_FOR_MIME = KINDS.word.extensions;

module.exports = { createWordToPdf, CONVERSION_FIELDS, EXTENSION_FOR_MIME };
