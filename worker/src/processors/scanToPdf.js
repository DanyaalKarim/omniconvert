/**
 * worker/src/processors/scanToPdf.js
 * T27 Scan to PDF (SRS FR-T27-01…02): photos of paper pages (taken with the phone camera or
 * picked from the gallery) become a clean PDF. Each photo is turned upright from its camera
 * data, then cleaned for reading: "auto" stretches the contrast and sharpens; the colour mode
 * keeps colour, makes it grey, or turns it into crisp black and white (smallest files, best for
 * text). The pages are then laid out by Image → PDF.
 */

const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');
const { ProcessingError } = require('../errors');
const { stamp } = require('../naming');
const { imageToPdf } = require('./imageToPdf');

const MAX_EDGE = 3508; // A4 at 300 dpi: enough for any print, keeps files small

async function cleanImage(input, { colour, enhance }, outputPath) {
  let image = sharp(await fs.readFile(input.path), { limitInputPixels: 100_000_000 })
    .rotate() // camera orientation
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' });
  if (colour !== 'color') image = image.grayscale();
  if (enhance !== 'none') image = image.normalise({ lower: 2, upper: 98 }).sharpen({ sigma: 0.8 });
  if (colour === 'bw') {
    // Black and white: lighten the paper first, then a fixed threshold, saved losslessly.
    await image
      .linear(1.15, 0)
      .threshold(150)
      .png({ compressionLevel: 9, palette: true })
      .toFile(outputPath);
    return 'image/png';
  }
  await image.jpeg({ quality: 85, mozjpeg: true }).toFile(outputPath);
  return 'image/jpeg';
}

async function scanToPdf({ inputs, options = {}, workDir, onProgress, now = new Date() }) {
  const cleaned = [];
  for (const [index, input] of inputs.entries()) {
    const outputPath = path.join(
      workDir,
      `scan-${index}.${options.colour === 'bw' ? 'png' : 'jpg'}`
    );
    let mimeType;
    try {
      mimeType = await cleanImage(input, options, outputPath);
    } catch {
      throw new ProcessingError(
        'IMAGE_UNREADABLE',
        `"${input.name}" could not be read as an image.`
      );
    }
    cleaned.push({ path: outputPath, name: input.name, mimeType });
    await onProgress?.(10 + Math.round(((index + 1) / inputs.length) * 50));
  }
  const result = await imageToPdf({
    inputs: cleaned,
    options: { pageSize: options.pageSize ?? 'a4', orientation: 'portrait', margin: 'none' },
    workDir,
    onProgress: (p) => onProgress?.(60 + Math.round((p / 100) * 25)),
    now,
  });
  result.outputs[0].name = `omniconvert-scan-${stamp(now)}.pdf`;
  return { ...result, engine: 'sharp+pdf-lib' };
}

module.exports = { scanToPdf, cleanImage };
