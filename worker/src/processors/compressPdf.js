/**
 * worker/src/processors/compressPdf.js
 * T04 Compress PDF (SRS FR-T04-01…04) — no Ghostscript (its AGPL licence is not needed):
 *   1. Images (pdf-lib + sharp): photos are re-encoded as JPEG at the level's quality and, if
 *      larger than the level's size cap, scaled down. Only images whose colours can be kept
 *      exactly are touched (RGB or grey, 8 bits, no colour-key masks or decode arrays); others
 *      stay as they are. A new image is kept only if it is clearly smaller.
 *   2. Structure (qpdf): objects packed into compressed object streams, every stream
 *      recompressed at the highest lossless setting, unused objects dropped.
 * Text and vector graphics are never re-drawn, so they stay sharp. The result is never larger
 * than the original: if nothing could be saved, the original is returned unchanged.
 */

const fs = require('fs/promises');
const path = require('path');
const zlib = require('zlib');
const sharp = require('sharp');
const { PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFArray, PDFDict } = require('pdf-lib');
const { ProcessingError } = require('../errors');
const { stamp, withExtension } = require('../naming');
const { oneOrZip } = require('../zipOutputs');
const { openPdf, transform, IN, OUT } = require('./pdfFile');

/** Per level: JPEG quality, longest side in pixels (null = keep), and whether lossless
 *  (Flate) images may become JPEG. */
const LEVELS = Object.freeze({
  less: { quality: 85, maxSide: null, convertLossless: false },
  recommended: { quality: 72, maxSide: 2400, convertLossless: true },
  extreme: { quality: 50, maxSide: 1600, convertLossless: true },
});

const KEEP_RATIO = 0.9; // a new image must be at least 10 % smaller

const name = (value) => (value instanceof PDFName ? value.asString() : null);

/** Number of colour channels if the image's colours can be kept exactly by sharp, else null. */
function channelsOf(dict, context) {
  let space = context.lookup(dict.get(PDFName.of('ColorSpace')));
  if (space instanceof PDFArray && name(space.get(0)) === '/ICCBased') {
    const profile = context.lookup(space.get(1));
    const n = profile?.dict?.get(PDFName.of('N'));
    return n instanceof PDFNumber && [1, 3].includes(n.asNumber()) ? n.asNumber() : null;
  }
  space = name(space);
  if (space === '/DeviceRGB') return 3;
  if (space === '/DeviceGray') return 1;
  return null; // CMYK, indexed, Lab, separations: left alone
}

function filterOf(dict, context) {
  const filter = context.lookup(dict.get(PDFName.of('Filter')));
  if (filter instanceof PDFArray) return filter.size() === 1 ? name(filter.get(0)) : 'chain';
  return name(filter);
}

/** Recompresses one image stream; returns the new stream or null to keep the original. */
async function recompressImage(stream, context, level) {
  const { dict } = stream;
  if (name(dict.get(PDFName.of('Subtype'))) !== '/Image') return null;
  if (dict.get(PDFName.of('ImageMask')) || dict.get(PDFName.of('Decode'))) return null;
  if (context.lookup(dict.get(PDFName.of('Mask'))) instanceof PDFArray) return null;
  const bits = dict.get(PDFName.of('BitsPerComponent'));
  if (!(bits instanceof PDFNumber) || bits.asNumber() !== 8) return null;
  const channels = channelsOf(dict, context);
  if (!channels) return null;
  const width = dict.get(PDFName.of('Width'))?.asNumber?.();
  const height = dict.get(PDFName.of('Height'))?.asNumber?.();
  if (!width || !height || width * height < 64 * 64) return null; // icons: not worth it

  const filter = filterOf(dict, context);
  let image;
  if (filter === '/DCTDecode') {
    image = sharp(Buffer.from(stream.contents), { failOn: 'error' });
  } else if (filter === '/FlateDecode' && level.convertLossless) {
    const parms = context.lookup(dict.get(PDFName.of('DecodeParms')));
    const predictor = parms instanceof PDFDict ? parms.get(PDFName.of('Predictor')) : null;
    if (predictor && predictor.asNumber() > 1) return null; // row filters: left alone
    const raw = zlib.inflateSync(Buffer.from(stream.contents));
    if (raw.length !== width * height * channels) return null;
    image = sharp(raw, { raw: { width, height, channels } });
  } else {
    return null;
  }

  if (level.maxSide && Math.max(width, height) > level.maxSide) {
    image = image.resize({ width: level.maxSide, height: level.maxSide, fit: 'inside' });
  }
  if (channels === 1) image = image.toColourspace('b-w');
  const { data, info } = await image
    .jpeg({ quality: level.quality, mozjpeg: true, chromaSubsampling: '4:2:0' })
    .toBuffer({ resolveWithObject: true });
  if (data.length >= stream.contents.length * KEEP_RATIO) return null;

  const newDict = dict.clone(context);
  newDict.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
  newDict.delete(PDFName.of('DecodeParms'));
  newDict.set(PDFName.of('Width'), PDFNumber.of(info.width));
  newDict.set(PDFName.of('Height'), PDFNumber.of(info.height));
  newDict.set(PDFName.of('Length'), PDFNumber.of(data.length));
  return PDFRawStream.of(newDict, new Uint8Array(data));
}

async function compressImages(bytes, level) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  let changed = 0;
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue;
    // An image sharp cannot read is kept exactly as it was.
    const replacement = await recompressImage(object, doc.context, level).catch(() => null);
    if (replacement) {
      doc.context.assign(ref, replacement);
      changed += 1;
    }
  }
  if (changed === 0) return bytes;
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

async function compressPdf({ inputs, options = {}, workDir, onProgress, now = new Date() }) {
  const level = LEVELS[options.level] ?? LEVELS.recommended;
  const files = [];
  for (const [index, input] of inputs.entries()) {
    const { bytes, pages, encrypted } = await openPdf(input);
    if (encrypted) {
      throw new ProcessingError(
        'PDF_ENCRYPTED',
        `"${input.name}" is password-protected or restricted. Unlock it first, then compress it.`
      );
    }
    // If pdf-lib cannot rebuild it, structure compression still applies.
    const smaller = await compressImages(bytes, level).catch(() => bytes);
    const packed = await transform(
      smaller,
      [
        IN,
        '--object-streams=generate',
        '--compress-streams=y',
        '--recompress-flate',
        '--compression-level=9',
        '--remove-unreferenced-resources=yes',
        OUT,
      ],
      input.name
    );
    const best = packed.length < bytes.length ? packed : bytes; // FR-T04-03: never larger
    const filePath = path.join(workDir, `compressed-${index}.pdf`);
    await fs.writeFile(filePath, best);
    files.push({
      path: filePath,
      name: withExtension(input.name, '.pdf'),
      mimeType: 'application/pdf',
      pageCount: pages,
    });
    await onProgress?.(10 + Math.round(((index + 1) / inputs.length) * 75));
  }
  return {
    engine: 'pdf-lib+sharp+qpdf',
    outputs: await oneOrZip(files, {
      workDir,
      zipName: `omniconvert-compressed-${stamp(now)}.zip`,
    }),
  };
}

module.exports = { compressPdf, LEVELS };
