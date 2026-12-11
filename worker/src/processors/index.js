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
const { createPdfToOffice } = require('./pdfToOffice');
const { ocrPdf } = require('./ocrPdf');
const { createGotenbergTools } = require('./gotenbergTools');
const { editPdf, pdfForms } = require('./editPdf');
const { redactPdf } = require('./redactPdf');
const { comparePdf } = require('./comparePdf');
const { scanToPdf } = require('./scanToPdf');
const { pdfToMarkdown } = require('./pdfToMarkdown');
const { organizePdf, pageNumbers, watermarkPdf, repairPdf, cropPdf } = require('./pageTools');
const { createWorkflowRunner } = require('./workflows');
const { createSignPdf } = require('./signPdf');
const { createAiSummarizer } = require('./aiSummarizer');
const { createTranslatePdf } = require('./translatePdf');

/**
 * @param {{ gotenbergUrl?: string|null, fetchImpl?: typeof fetch, production?: boolean,
 *   ai?: { provider?: string|null, apiKey?: string|null, model?: string|null },
 *   translate?: { provider?: string|null, apiKey?: string|null },
 *   signing?: { p12Base64?: string|null, p12Password?: string|null } }} [settings]
 */
function createProcessors(settings = {}) {
  const gotenberg = createGotenbergTools(settings);
  let table;
  table = Object.freeze({
    // MVP and v1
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
    'organize-pdf': organizePdf,
    'page-numbers': pageNumbers,
    'watermark-pdf': watermarkPdf,
    'html-to-pdf': gotenberg.htmlToPdf,
    'repair-pdf': repairPdf,
    'crop-pdf': cropPdf,
    // v2
    'pdf-to-word': createPdfToOffice('word'),
    'pdf-to-powerpoint': createPdfToOffice('powerpoint'),
    'pdf-to-excel': createPdfToOffice('excel'),
    'ocr-pdf': ocrPdf,
    'pdf-to-pdfa': gotenberg.pdfToPdfa,
    'edit-pdf': editPdf,
    'compare-pdf': comparePdf,
    'redact-pdf': redactPdf,
    'pdf-forms': pdfForms,
    'scan-to-pdf': scanToPdf,
    'pdf-to-markdown': pdfToMarkdown,
    workflows: createWorkflowRunner(() => table),
    // Future tools (T30–T32)
    'sign-pdf': createSignPdf(settings.signing),
    'ai-summarizer': createAiSummarizer({
      ...settings.ai,
      production: settings.production,
      fetchImpl: settings.fetchImpl,
    }),
    'translate-pdf': createTranslatePdf({
      ...settings.translate,
      gotenbergUrl: settings.gotenbergUrl,
      fetchImpl: settings.fetchImpl,
    }),
  });
  return table;
}

/** The processors without an Office engine (tests and tools that need none). */
const PROCESSORS = createProcessors();

module.exports = { createProcessors, PROCESSORS };
