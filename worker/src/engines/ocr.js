/**
 * worker/src/engines/ocr.js
 * Text recognition with tesseract.js (Apache-2.0; Tesseract's LSTM engine compiled to
 * WebAssembly). The trained language data ships with the worker (@tesseract.js-data), so pages
 * are never sent anywhere and nothing is downloaded at run time.
 *
 * One recogniser per language set is kept for the life of the worker process: creating one
 * loads ~10 MB of model data, which would otherwise be repeated for every task.
 */

const path = require('path');

/** Languages offered, mapped to their data package (SRS FR-T21-02). */
const LANGUAGES = Object.freeze({ eng: '@tesseract.js-data/eng' });

const recognisers = new Map();

function langPathFor(language) {
  const pkg = LANGUAGES[language];
  if (!pkg) throw new Error(`OCR language not installed: ${language}`);
  return path.join(path.dirname(require.resolve(`${pkg}/package.json`)), '4.0.0_best_int');
}

async function recogniserFor(language) {
  if (!recognisers.has(language)) {
    const created = (async () => {
      const { createWorker, OEM } = require('tesseract.js');
      return createWorker(language, OEM.LSTM_ONLY, {
        langPath: langPathFor(language),
        cacheMethod: 'none',
        gzip: true,
      });
    })();
    recognisers.set(language, created);
    created.catch(() => recognisers.delete(language));
  }
  return recognisers.get(language);
}

/**
 * Recognises the words on an image.
 * @param {Buffer} image PNG or JPEG
 * @returns {Promise<{ text: string, confidence: number,
 *   words: { text: string, confidence: number, x0: number, y0: number, x1: number, y1: number }[] }>}
 *   positions in image pixels
 */
async function recognise(image, { language = 'eng' } = {}) {
  const recogniser = await recogniserFor(language);
  const { data } = await recogniser.recognize(image, {}, { text: true, blocks: true });
  const words = (data.blocks ?? [])
    .flatMap((block) => block.paragraphs)
    .flatMap((paragraph) => paragraph.lines)
    .flatMap((line) => line.words)
    .filter((word) => word.text.trim() !== '')
    .map((word) => ({ text: word.text, confidence: word.confidence, ...word.bbox }));
  return { text: data.text ?? '', confidence: data.confidence ?? 0, words };
}

/** Frees the recognisers (worker shutdown and tests). */
async function closeOcr() {
  const all = [...recognisers.values()];
  recognisers.clear();
  await Promise.all(all.map((p) => p.then((r) => r.terminate()).catch(() => {})));
}

module.exports = { recognise, closeOcr, LANGUAGES };
