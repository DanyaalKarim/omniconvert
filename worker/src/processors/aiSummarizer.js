/**
 * worker/src/processors/aiSummarizer.js
 * T31 AI Summarizer: reads a PDF's text and returns a summary with key points, as a PDF, a Word
 * document or Markdown. Scanned pages are skipped (OCR PDF first). Results are labelled as
 * AI-generated, or as a basic summary when no AI service is set up (development only).
 */

const fs = require('fs/promises');
const path = require('path');
const { stamp, withExtension } = require('../naming');
const { oneOrZip } = require('../zipOutputs');
const { readDocument, plainText, scannedNote } = require('../engines/documentText');
const { createSummarizer } = require('../engines/ai');
const { writeTextPdf, canWrite } = require('../engines/textPdf');
const { writeDocx } = require('../engines/ooxml');

const LABELS = Object.freeze({
  basic:
    'Basic summary made from the document’s most important sentences (no AI service is set up).',
  ai: 'Summary written by AI: check important details against the document.',
});

function markdown({ title, summary, keyPoints }, source) {
  return (
    `# ${title}\n\n_Summary of ${source}_\n\n## Key points\n\n` +
    keyPoints.map((point) => `- ${point}`).join('\n') +
    `\n\n## Summary\n\n${summary}\n`
  );
}

async function writeResult(result, { input, format, workDir, index, notes }) {
  const title = result.title || `Summary of ${withExtension(input.name, '')}`;
  const paragraphs = result.summary
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const label = result.provider === 'basic' ? LABELS.basic : LABELS.ai;
  let kind = format;
  if (
    kind === 'pdf' &&
    !(await canWrite([title, result.summary, ...result.keyPoints, input.name]))
  ) {
    kind = 'docx';
    notes.push(
      'This summary uses characters the PDF summary layout cannot show, so it is a Word document instead.'
    );
  }

  const base = path.join(workDir, `summary-${index}`);
  if (kind === 'markdown') {
    await fs.writeFile(`${base}.md`, markdown({ ...result, title }, input.name), 'utf8');
    return {
      path: `${base}.md`,
      name: withExtension(input.name, '-summary.md'),
      mimeType: 'text/markdown',
      pageCount: null,
    };
  }
  if (kind === 'docx') {
    const blocks = [
      { kind: 'heading', level: 1, text: title },
      { kind: 'paragraph', text: `Summary of ${input.name}. ${label}` },
      { kind: 'heading', level: 2, text: 'Key points' },
      ...result.keyPoints.map((text) => ({ kind: 'list', ordered: false, text })),
      { kind: 'heading', level: 2, text: 'Summary' },
      ...paragraphs.map((text) => ({ kind: 'paragraph', text })),
    ];
    const data = await writeDocx({
      blocks,
      page: { widthPt: 595.28, heightPt: 841.89, marginPt: 60 },
      title,
    });
    await fs.writeFile(`${base}.docx`, data);
    return {
      path: `${base}.docx`,
      name: withExtension(input.name, '-summary.docx'),
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      pageCount: null,
    };
  }
  const { bytes, pageCount } = await writeTextPdf(
    [
      { kind: 'title', text: title },
      { kind: 'subtitle', text: `Summary of ${input.name} · ${label}` },
      { kind: 'heading', text: 'Key points' },
      ...result.keyPoints.map((text) => ({ kind: 'bullet', text })),
      { kind: 'heading', text: 'Summary' },
      ...paragraphs.map((text) => ({ kind: 'paragraph', text })),
    ],
    { title }
  );
  await fs.writeFile(`${base}.pdf`, bytes);
  return {
    path: `${base}.pdf`,
    name: withExtension(input.name, '-summary.pdf'),
    mimeType: 'application/pdf',
    pageCount,
  };
}

/** @param {Parameters<typeof createSummarizer>[0]} settings */
function createAiSummarizer(settings = {}) {
  const summarizer = createSummarizer(settings);
  return async function aiSummarizer({
    inputs,
    options = {},
    workDir,
    onProgress,
    signal,
    now = new Date(),
  }) {
    const format = ['pdf', 'docx', 'markdown'].includes(options.format) ? options.format : 'pdf';
    const notes = [];
    const files = [];
    let provider = summarizer.provider;
    for (const [index, input] of inputs.entries()) {
      const { pages, scanned } = await readDocument(input, signal);
      notes.push(...scannedNote(scanned));
      const result = await summarizer.summarize(plainText(pages), {
        length: options.length,
        language: options.language,
        signal,
      });
      provider = result.provider;
      if (result.truncated) {
        notes.push(
          `"${input.name}" is very long, so only its first part was summarised. Split it to summarise the rest.`
        );
      }
      files.push(await writeResult(result, { input, format, workDir, index, notes }));
      await onProgress?.(10 + Math.round(((index + 1) / inputs.length) * 80));
    }
    notes.unshift(provider === 'basic' ? LABELS.basic : LABELS.ai);
    return {
      engine: provider === 'basic' ? 'basic-summary' : `ai-${provider}`,
      fidelity: { gate: 'report', notes },
      outputs: await oneOrZip(files, {
        workDir,
        zipName: `omniconvert-summaries-${stamp(now)}.zip`,
      }),
    };
  };
}

module.exports = { createAiSummarizer };
