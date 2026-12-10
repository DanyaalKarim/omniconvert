/**
 * worker/src/processors/protectPdf.js
 * T07 Protect PDF (SRS FR-T07-01…04), with qpdf: AES-256 encryption (PDF 2.0 / R6), the
 * strongest standard PDF encryption. The password opens the file and allows everything; a
 * random owner password is used so restrictions can never be lifted without it.
 * The password exists only in this process's memory: it comes from the sealed queue job,
 * is passed to qpdf inside the same process (no command line another program could read),
 * and is never logged or stored.
 */

const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const { ProcessingError } = require('../errors');
const { stamp, withExtension } = require('../naming');
const { oneOrZip } = require('../zipOutputs');
const { openPdf, transform, IN, OUT } = require('./pdfFile');

async function protectPdf({ inputs, options = {}, workDir, onProgress, now = new Date() }) {
  if (!options.password) {
    throw new ProcessingError('PASSWORD_REQUIRED', 'Enter a password to protect your PDF.');
  }
  const files = [];
  for (const [index, input] of inputs.entries()) {
    const { bytes, pages, encrypted } = await openPdf(input);
    if (encrypted) {
      throw new ProcessingError(
        'PDF_ALREADY_PROTECTED',
        `"${input.name}" already has a password or restrictions. Unlock it first, then protect it again.`
      );
    }
    const content = await transform(
      bytes,
      [
        '--encrypt',
        `--user-password=${options.password}`,
        `--owner-password=${crypto.randomBytes(24).toString('base64url')}`,
        '--bits=256',
        '--',
        IN,
        OUT,
      ],
      input.name
    );
    const filePath = path.join(workDir, `protected-${index}.pdf`);
    await fs.writeFile(filePath, content);
    files.push({
      path: filePath,
      name: withExtension(input.name, '.pdf'),
      mimeType: 'application/pdf',
      pageCount: pages,
    });
    await onProgress?.(10 + Math.round(((index + 1) / inputs.length) * 75));
  }
  return {
    engine: 'qpdf',
    outputs: await oneOrZip(files, { workDir, zipName: `omniconvert-protected-${stamp(now)}.zip` }),
  };
}

module.exports = { protectPdf };
