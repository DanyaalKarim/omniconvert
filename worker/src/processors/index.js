/**
 * worker/src/processors/index.js
 * Tool slug → processor. A processor receives the input files on local disk (in order) and
 * returns { outputs, engine, fidelity? } for the files it wrote to its private working folder.
 */

const { mergePdf } = require('./mergePdf');
const { imageToPdf } = require('./imageToPdf');
const { createWordToPdf } = require('./wordToPdf');

/** @param {{ gotenbergUrl?: string|null, fetchImpl?: typeof fetch }} [settings] */
function createProcessors(settings = {}) {
  return Object.freeze({
    'merge-pdf': mergePdf,
    'image-to-pdf': imageToPdf,
    'word-to-pdf': createWordToPdf(settings),
  });
}

/** The processors without an Office engine (tests and tools that need none). */
const PROCESSORS = createProcessors();

module.exports = { createProcessors, PROCESSORS };
