/**
 * worker/src/processors/pdfFile.js
 * What every qpdf-based tool needs to know about an input PDF before working on it: can it be
 * opened (with the password given, if any), how many pages it has, and whether it carries
 * encryption. Failures become the plain-language errors of SRS FR-CORE-23.
 */

const fs = require('fs/promises');
const { runQpdf, succeeded } = require('../engines/qpdf');
const { ProcessingError } = require('../errors');

const IN = '/in.pdf';

const corrupt = (name) => new ProcessingError('PDF_CORRUPT', `"${name}" appears to be damaged.`);

const passwordNeeded = (name, unlockHint = true) =>
  new ProcessingError(
    'PDF_ENCRYPTED',
    unlockHint
      ? `"${name}" is password-protected. Unlock it first, then try again.`
      : `"${name}" needs its password to open.`
  );

/**
 * @param {{ path: string, name: string }} input
 * @param {{ password?: string }} [options]
 * @returns {Promise<{ bytes: Buffer, pages: number, encrypted: boolean }>}
 * @throws {ProcessingError} PDF_ENCRYPTED when a password is needed (or wrong), PDF_CORRUPT
 *   when the file cannot be read; `error.wrongPassword` tells the two password cases apart
 */
async function openPdf(input, { password } = {}) {
  const bytes = await fs.readFile(input.path);
  const passwordArgs = password ? [`--password=${password}`] : [];
  const pages = await runQpdf([...passwordArgs, '--show-npages', IN], { files: { [IN]: bytes } });
  if (!succeeded(pages.code)) {
    if (pages.messages.some((message) => /invalid password/i.test(message))) {
      const err = passwordNeeded(input.name);
      err.wrongPassword = Boolean(password);
      throw err;
    }
    throw corrupt(input.name);
  }
  const count = Number.parseInt(
    pages.messages.find((line) => /^\d+$/.test(line.trim())),
    10
  );
  if (!Number.isInteger(count) || count < 1) throw corrupt(input.name);

  // --is-encrypted must open the file too, so it needs the same password.
  const encryption = await runQpdf([...passwordArgs, '--is-encrypted', IN], {
    files: { [IN]: bytes },
  });
  return { bytes, pages: count, encrypted: encryption.code === 0 };
}

/**
 * Runs one qpdf command on one input and returns the bytes written to OUT.
 * A failure here, after the file opened fine, means qpdf could not rebuild it.
 */
const OUT = '/out.pdf';
async function transform(bytes, args, name) {
  const result = await runQpdf(args, { files: { [IN]: bytes }, read: [OUT] });
  if (!succeeded(result.code) || !result.outputs[OUT]) throw corrupt(name);
  return result.outputs[OUT];
}

module.exports = { openPdf, transform, corrupt, IN, OUT };
