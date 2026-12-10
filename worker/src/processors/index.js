/**
 * worker/src/processors/index.js
 * Tool slug → processor. A processor receives the input files on local disk (in order) and
 * returns the output files it wrote to its private working folder.
 */

const { mergePdf } = require('./mergePdf');

const PROCESSORS = Object.freeze({
  'merge-pdf': mergePdf,
});

module.exports = { PROCESSORS };
