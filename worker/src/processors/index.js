/**
 * worker/src/processors/index.js
 * Tool slug → processor. A processor receives the input files on local disk (in order) and
 * returns { outputs, engine, fidelity? } for the files it wrote to its private working folder.
 */

const { mergePdf } = require('./mergePdf');
const { imageToPdf } = require('./imageToPdf');
const { createOfficeToPdf } = require('./officeToPdf');
const { splitPdf } = require('./splitPdf');
const { rotatePdf } = require('./rotatePdf');
const { protectPdf } = require('./protectPdf');
const { unlockPdf } = require('./unlockPdf');
const { compressPdf } = require('./compressPdf');
const { pdfToJpg } = require('./pdfToJpg');

/** @param {{ gotenbergUrl?: string|null, fetchImpl?: typeof fetch }} [settings] */
function createProcessors(settings = {}) {
  return Object.freeze({
    'merge-pdf': mergePdf,
    'image-to-pdf': imageToPdf,
    'word-to-pdf': createOfficeToPdf('word', settings),
    'excel-to-pdf': createOfficeToPdf('excel', settings),
    'powerpoint-to-pdf': createOfficeToPdf('powerpoint', settings),
    'split-pdf': splitPdf,
    'rotate-pdf': rotatePdf,
    'protect-pdf': protectPdf,
    'unlock-pdf': unlockPdf,
    'compress-pdf': compressPdf,
    'pdf-to-jpg': pdfToJpg,
  });
}

/** The processors without an Office engine (tests and tools that need none). */
const PROCESSORS = createProcessors();

module.exports = { createProcessors, PROCESSORS };
