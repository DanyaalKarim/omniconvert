/**
 * worker/src/processors/imageToPdf.js
 * T02 Image to PDF (SRS FR-T02-01…03, 05, 06): one image per page in the user's order, upright,
 * scaled to fit the page without cropping or distortion, centred.
 *
 * Quality: a plain JPEG goes into the PDF byte for byte. Phone photos that are only *marked* as
 * rotated (EXIF orientation 3, 6 or 8) are also embedded untouched and turned on the page, so
 * they are never re-compressed. Only images that must change (CMYK, mirrored orientations,
 * transparency, WEBP) are decoded by sharp, and then saved without loss where possible.
 */

const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');
const { PDFDocument, degrees } = require('pdf-lib');
const { ProcessingError } = require('../errors');
const { stamp, withExtension } = require('../naming');

const MM = 72 / 25.4;
const PAGE_SIZES = Object.freeze({ a4: [595.28, 841.89], letter: [612, 792] });
const MARGINS = Object.freeze({ none: 0, small: 10 * MM, large: 20 * MM });
const MAX_PIXELS = 100_000_000; // 100 megapixels: bigger images are refused, not decoded
const MAX_PAGE_POINTS = 14_400; // the largest page a PDF reader must support (200 inches)
const DEFAULT_DPI = 96;

// Images are read into memory first and sharp's file cache is off, so no file stays open:
// on Windows an open file could not be deleted with the task's temporary folder (FR-STO-08).
sharp.cache(false);

/** EXIF orientations that are pure rotations, as the angle to turn the image on the page. */
const ROTATION_FOR_ORIENTATION = Object.freeze({ 1: 0, 3: 180, 6: -90, 8: 90 });

/**
 * Adds the user's clockwise rotation (FR-T02-04) to the angle the image is drawn at.
 * pdf-lib turns counter-clockwise, so a clockwise turn is subtracted; the result is one of
 * 0, 90, 180 or -90. The image bytes are not touched, so nothing is re-compressed.
 */
function withUserRotation(angle, clockwise = 0) {
  const turned = (((angle - clockwise) % 360) + 360) % 360;
  return turned === 270 ? -90 : turned;
}

/**
 * Where to draw an image so it appears upright and fitted in `box`.
 * pdf-lib turns an image around its lower-left corner, so the corner moves with the angle.
 * @returns {{x:number, y:number, width:number, height:number, rotate:number}}
 */
function placement({ pixelWidth, pixelHeight, angle, box }) {
  const quarterTurn = Math.abs(angle) === 90;
  const shownWidth = quarterTurn ? pixelHeight : pixelWidth;
  const shownHeight = quarterTurn ? pixelWidth : pixelHeight;
  const scale = Math.min(box.width / shownWidth, box.height / shownHeight);
  const fittedWidth = shownWidth * scale;
  const fittedHeight = shownHeight * scale;
  const left = box.x + (box.width - fittedWidth) / 2;
  const bottom = box.y + (box.height - fittedHeight) / 2;
  const width = pixelWidth * scale; // the image's own size before turning
  const height = pixelHeight * scale;

  const corner = {
    0: { x: left, y: bottom },
    [-90]: { x: left, y: bottom + width },
    90: { x: left + height, y: bottom },
    180: { x: left + width, y: bottom + height },
  }[angle];
  return { ...corner, width, height, rotate: angle };
}

/** Page size in points for the chosen options and the image as shown. */
function pageFor(options, shownWidth, shownHeight, dpi) {
  const margin = MARGINS[options.margin ?? 'none'];
  if (options.pageSize === 'fit') {
    const scale = Math.min(
      72 / dpi,
      (MAX_PAGE_POINTS - 2 * margin) / Math.max(shownWidth, shownHeight)
    );
    return {
      width: shownWidth * scale + 2 * margin,
      height: shownHeight * scale + 2 * margin,
      margin,
    };
  }
  const [short, long] = PAGE_SIZES[options.pageSize ?? 'a4'];
  const landscape = options.orientation === 'landscape';
  return { width: landscape ? long : short, height: landscape ? short : long, margin };
}

/** Reads an image and decides how to embed it with the least change. */
async function prepare(input) {
  const original = await fs.readFile(input.path);
  let meta;
  try {
    meta = await sharp(original, { limitInputPixels: MAX_PIXELS }).metadata();
  } catch (err) {
    if (/pixel limit/i.test(err.message)) {
      throw new ProcessingError(
        'IMAGE_TOO_LARGE',
        `"${input.name}" is too large (over 100 megapixels). Make it smaller and try again.`
      );
    }
    throw new ProcessingError('IMAGE_UNREADABLE', `"${input.name}" could not be read as an image.`);
  }
  const unreadable = () =>
    new ProcessingError('IMAGE_UNREADABLE', `"${input.name}" could not be read as an image.`);
  if (!meta.width || !meta.height) throw unreadable();

  const dpi = meta.density && meta.density >= 30 ? meta.density : DEFAULT_DPI;
  const orientation = meta.orientation ?? 1;
  const angle = ROTATION_FOR_ORIENTATION[orientation];
  const plainColour = meta.space === 'srgb' || meta.space === 'b-w';

  // 1. JPEG that only needs turning (or nothing): embed the original bytes.
  if (meta.format === 'jpeg' && plainColour && angle !== undefined) {
    return {
      kind: 'jpg',
      bytes: original,
      pixelWidth: meta.width,
      pixelHeight: meta.height,
      angle,
      dpi,
    };
  }

  // 2. Everything else: decode, apply the orientation, normalise to sRGB, then re-encode.
  try {
    const pipeline = sharp(original, { limitInputPixels: MAX_PIXELS })
      .rotate() // applies EXIF orientation, including mirrored ones
      .toColourspace('srgb');
    const lossless = meta.hasAlpha || meta.format === 'png';
    const { data, info } = await (
      lossless
        ? pipeline.png({ compressionLevel: 6 })
        : pipeline.jpeg({ quality: 95, chromaSubsampling: '4:4:4', mozjpeg: true })
    ).toBuffer({ resolveWithObject: true });
    return {
      kind: lossless ? 'png' : 'jpg',
      bytes: data,
      pixelWidth: info.width,
      pixelHeight: info.height,
      angle: 0,
      dpi,
    };
  } catch {
    throw unreadable();
  }
}

async function imageToPdf({ inputs, options = {}, workDir, onProgress, now = new Date() }) {
  const pdf = await PDFDocument.create();

  for (const [index, input] of inputs.entries()) {
    const image = await prepare(input);
    image.angle = withUserRotation(image.angle, options.rotations?.[index] ?? 0);
    const embedded =
      image.kind === 'jpg' ? await pdf.embedJpg(image.bytes) : await pdf.embedPng(image.bytes);

    const quarterTurn = Math.abs(image.angle) === 90;
    const shownWidth = quarterTurn ? image.pixelHeight : image.pixelWidth;
    const shownHeight = quarterTurn ? image.pixelWidth : image.pixelHeight;
    const page = pageFor(options, shownWidth, shownHeight, image.dpi);
    const pdfPage = pdf.addPage([page.width, page.height]);
    const box = {
      x: page.margin,
      y: page.margin,
      width: page.width - 2 * page.margin,
      height: page.height - 2 * page.margin,
    };
    const at = placement({
      pixelWidth: image.pixelWidth,
      pixelHeight: image.pixelHeight,
      angle: image.angle,
      box,
    });
    pdfPage.drawImage(embedded, { ...at, rotate: degrees(at.rotate) });
    await onProgress?.(10 + Math.round(((index + 1) / inputs.length) * 75));
  }

  pdf.setProducer('OmniConvert');
  pdf.setCreator('OmniConvert Image to PDF');
  const outputPath = path.join(workDir, 'images.pdf');
  await fs.writeFile(outputPath, await pdf.save());

  return {
    engine: 'sharp+pdf-lib',
    outputs: [
      {
        path: outputPath,
        name:
          inputs.length === 1
            ? withExtension(inputs[0].name, '.pdf')
            : `omniconvert-images-${stamp(now)}.pdf`,
        mimeType: 'application/pdf',
        pageCount: pdf.getPageCount(),
      },
    ],
  };
}

module.exports = { imageToPdf, placement, pageFor, withUserRotation, PAGE_SIZES, MARGINS };
