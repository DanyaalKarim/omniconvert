/**
 * worker/src/processors/signPdf.js
 * T30 Sign PDF.
 *
 * 1. Visible signature: the picture the user drew, typed or uploaded on the website, placed in
 *    the boxes they drew on the pages (fractions of the page as shown, like Edit PDF). It arrives
 *    as `options.signature = { image, placements }`, sealed in the queue job, never stored.
 * 2. Digital signature (optional, on by default): a PKCS#7 / CMS signature over the whole file
 *    (adbe.pkcs7.detached, SHA-256) with @signpdf. Any later change to the file is detected by
 *    PDF readers. Its signature field sits on the first visible signature.
 *
 * Signing changes the file, so a PDF that already carries a digital signature is refused: the
 * earlier signature would stop being valid.
 */

const fs = require('fs/promises');
const path = require('path');
const sharp = require('sharp');
const { PDFDocument, degrees } = require('pdf-lib');
const { SignPdf } = require('@signpdf/signpdf');
const { P12Signer } = require('@signpdf/signer-p12');
const { pdflibAddPlaceholder } = require('@signpdf/placeholder-pdf-lib');
const { ProcessingError } = require('../errors');
const { withExtension } = require('../naming');
const { corruptError, encryptedError } = require('../engines/pdfjs');
const { geometry, toUser, fractionToShown } = require('../pageGeometry');
const { createCertificateSource } = require('../engines/signing');

const DATA_URL = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/;
/** Room for the CMS signature: a certificate chain of a few certificates fits easily. */
const SIGNATURE_LENGTH = 16384;

function alreadySigned(bytes) {
  // A signed PDF records which bytes the signature covers in a /ByteRange entry.
  return /\/ByteRange\s*\[/.test(bytes.toString('latin1'));
}

async function signatureImage(dataUrl) {
  const match = DATA_URL.exec(dataUrl ?? '');
  if (!match) {
    throw new ProcessingError('SIGNATURE_MISSING', 'Draw, type or upload your signature first.');
  }
  try {
    // Re-encoded as PNG (keeps transparency) and limited in size: the picture comes from the
    // browser, so nothing in it is trusted beyond its pixels.
    return await sharp(Buffer.from(match[2], 'base64'), { limitInputPixels: 4_000_000 })
      .resize({ width: 1600, height: 800, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
  } catch {
    throw new ProcessingError('SIGNATURE_UNREADABLE', 'The signature picture could not be read.');
  }
}

/** The largest size the picture can have inside the box, centred in it (points, as shown). */
function fit(shown, ratio) {
  let w = shown.w;
  let h = w / ratio;
  if (h > shown.h) {
    h = shown.h;
    w = h * ratio;
  }
  return { x: shown.x + (shown.w - w) / 2, y: shown.y + (shown.h - h) / 2, w, h };
}

/**
 * @param {{ p12Base64?: string|null, p12Password?: string|null, now?: () => Date }} [settings]
 */
function createSignPdf(settings = {}) {
  const certificate = createCertificateSource(settings);
  const signer = new SignPdf();

  return async function signPdf({ inputs, options = {}, workDir, onProgress }) {
    const input = inputs[0];
    const bytes = await fs.readFile(input.path);
    if (alreadySigned(bytes)) {
      throw new ProcessingError(
        'ALREADY_SIGNED',
        `"${input.name}" already has a digital signature. Changing the file would break it, so it was not signed again.`
      );
    }
    let pdf;
    try {
      pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    } catch (err) {
      if (/encrypted/i.test(err?.message ?? '')) throw encryptedError(input.name);
      throw corruptError(input.name);
    }

    const placements = Array.isArray(options.signature?.placements)
      ? options.signature.placements
      : [];
    if (placements.length === 0) {
      throw new ProcessingError('SIGNATURE_MISSING', 'Place your signature on a page first.');
    }
    const png = await signatureImage(options.signature?.image);
    const image = await pdf.embedPng(png);
    const ratio = image.width / image.height;
    const pages = pdf.getPages();

    let firstWidget = null;
    for (const placement of placements) {
      const page = pages[placement.page - 1];
      if (!page) {
        throw new ProcessingError(
          'PAGE_OUT_OF_RANGE',
          `This PDF has ${pages.length} page${pages.length === 1 ? '' : 's'}; a signature was placed on page ${placement.page}.`
        );
      }
      const g = geometry(page);
      const box = fit(fractionToShown(g, placement), ratio);
      // Drawn upright as the page is shown: from the box's lower-left corner, turned with the page.
      const origin = toUser(g, box.x, box.y + box.h);
      page.drawImage(image, {
        x: origin.x,
        y: origin.y,
        width: box.w,
        height: box.h,
        rotate: degrees(g.rotation),
      });
      if (!firstWidget) {
        const a = toUser(g, box.x, box.y);
        const b = toUser(g, box.x + box.w, box.y + box.h);
        firstWidget = {
          page,
          rect: [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)],
        };
      }
    }
    await onProgress?.(50);

    const name = typeof options.name === 'string' && options.name.trim() ? options.name.trim() : '';
    const reason =
      typeof options.reason === 'string' && options.reason.trim()
        ? options.reason.trim()
        : 'Signed with OmniConvert';
    const notes = [
      `Signature placed ${placements.length === 1 ? 'once' : `${placements.length} times`}.`,
    ];

    let output;
    if (options.digital === 'no') {
      output = Buffer.from(await pdf.save());
    } else {
      const cert = certificate();
      pdflibAddPlaceholder({
        pdfDoc: pdf,
        pdfPage: firstWidget.page,
        reason,
        contactInfo: '',
        name: name || cert.name || 'OmniConvert user',
        location: '',
        signatureLength: SIGNATURE_LENGTH,
        widgetRect: firstWidget.rect,
        appName: 'OmniConvert',
      });
      // The placeholder must stay readable in the saved bytes, so no compressed object streams.
      const prepared = Buffer.from(await pdf.save({ useObjectStreams: false }));
      try {
        output = await signer.sign(
          prepared,
          new P12Signer(cert.p12, { passphrase: cert.passphrase })
        );
      } catch {
        throw new ProcessingError(
          'SIGNING_FAILED',
          'The digital signature could not be added. Please try again.'
        );
      }
      notes.push(
        cert.selfSigned
          ? 'Digitally signed with OmniConvert’s own certificate: readers will notice any later change, but show the signer as “not verified”.'
          : `Digitally signed with the certificate of ${cert.name ?? 'this service'}: readers will notice any later change.`
      );
    }
    await onProgress?.(85);

    const filePath = path.join(workDir, 'signed.pdf');
    await fs.writeFile(filePath, output);
    return {
      engine: options.digital === 'no' ? 'pdf-lib' : 'pdf-lib+signpdf',
      fidelity: { gate: 'report', notes },
      outputs: [
        {
          path: filePath,
          name: withExtension(input.name, '-signed.pdf'),
          mimeType: 'application/pdf',
          pageCount: pages.length,
        },
      ],
    };
  };
}

module.exports = { createSignPdf, alreadySigned, fit };
