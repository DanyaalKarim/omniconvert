/**
 * worker/src/processors/unlockPdf.js
 * T08 Unlock PDF (SRS FR-T08-01…03), with qpdf: removes the password and every restriction
 * (printing, copying, editing). A PDF that opens without a password only has restrictions and
 * is unlocked straight away; one that needs a password to open is unlocked with the password
 * the user gives. Like Protect PDF, the password lives only in this process's memory.
 */

const fs = require('fs/promises');
const path = require('path');
const { ProcessingError } = require('../errors');
const { stamp, withExtension } = require('../naming');
const { oneOrZip } = require('../zipOutputs');
const { openPdf, transform, IN, OUT } = require('./pdfFile');

async function unlockPdf({ inputs, options = {}, workDir, onProgress, now = new Date() }) {
  const files = [];
  for (const [index, input] of inputs.entries()) {
    let opened;
    let usedPassword = false;
    try {
      // Restrictions only: opens without a password. Otherwise try the user's password.
      opened = await openPdf(input).catch((err) => {
        if (err.code !== 'PDF_ENCRYPTED' || !options.password) throw err;
        usedPassword = true;
        return openPdf(input, { password: options.password });
      });
    } catch (err) {
      if (err.code !== 'PDF_ENCRYPTED') throw err;
      throw err.wrongPassword
        ? new ProcessingError(
            'PASSWORD_INCORRECT',
            `The password for "${input.name}" is not correct. Check it and try again.`
          )
        : new ProcessingError(
            'PASSWORD_REQUIRED',
            `"${input.name}" needs its password to open. Enter it and try again.`
          );
    }
    if (!opened.encrypted) {
      throw new ProcessingError(
        'PDF_NOT_PROTECTED',
        `"${input.name}" has no password or restrictions, so there is nothing to unlock.`
      );
    }
    const passwordArgs = usedPassword ? [`--password=${options.password}`] : [];
    const content = await transform(
      opened.bytes,
      [...passwordArgs, '--decrypt', IN, OUT],
      input.name
    );
    const filePath = path.join(workDir, `unlocked-${index}.pdf`);
    await fs.writeFile(filePath, content);
    files.push({
      path: filePath,
      name: withExtension(input.name, '.pdf'),
      mimeType: 'application/pdf',
      pageCount: opened.pages,
    });
    await onProgress?.(10 + Math.round(((index + 1) / inputs.length) * 75));
  }
  return {
    engine: 'qpdf',
    outputs: await oneOrZip(files, { workDir, zipName: `omniconvert-unlocked-${stamp(now)}.zip` }),
  };
}

module.exports = { unlockPdf };
