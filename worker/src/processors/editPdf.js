/**
 * worker/src/processors/editPdf.js
 * T23 Edit PDF (SRS FR-T23-01…03) and T26 PDF Forms (FR-T26-01…03), with pdf-lib.
 *
 * Edit: the website sends a list of additions placed on the pages as the user sees them
 * (fractions of the shown page, so zoom does not matter):
 *   { type: 'text', page, x, y, text, size, color, font, bold }   — new text
 *   { type: 'rect', page, x, y, w, h, fill, stroke, opacity }      — box, white-out, highlight
 * They are drawn on top of the existing content; nothing under them is removed. (Removing
 * content for good is Redact PDF.)
 *
 * Forms: fills the PDF's own form fields by name, then optionally flattens them so the answers
 * become ordinary page content that can no longer be changed.
 */

const fs = require('fs/promises');
const path = require('path');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const { ProcessingError } = require('../errors');
const { withExtension } = require('../naming');
const { corruptError, encryptedError } = require('../engines/pdfjs');
const { geometry, rectToUser, fractionToShown, textOrigin } = require('../pageGeometry');

const FONTS = Object.freeze({
  sans: [StandardFonts.Helvetica, StandardFonts.HelveticaBold],
  serif: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold],
  mono: [StandardFonts.Courier, StandardFonts.CourierBold],
});

function colour(hex, fallback = null) {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!match) return fallback;
  const n = Number.parseInt(match[1], 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

async function loadPdf(input) {
  const bytes = await fs.readFile(input.path);
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (err) {
    if (/encrypted/i.test(err?.message ?? '')) throw encryptedError(input.name);
    throw corruptError(input.name);
  }
}

/** Characters the standard fonts cannot write; reported back instead of failing the task. */
function splitWritable(font, text) {
  const supported = new Set(font.getCharacterSet());
  let dropped = 0;
  const kept = [...text]
    .filter((ch) => {
      if (ch === '\n' || supported.has(ch.codePointAt(0))) return true;
      dropped += 1;
      return false;
    })
    .join('');
  return { kept, dropped };
}

async function editPdf({ inputs, options = {}, workDir, onProgress }) {
  const input = inputs[0];
  const pdf = await loadPdf(input);
  const pages = pdf.getPages();
  const edits = Array.isArray(options.edits) ? options.edits : [];
  const fonts = new Map();
  const fontFor = async (family, bold) => {
    const name = (FONTS[family] ?? FONTS.sans)[bold ? 1 : 0];
    if (!fonts.has(name)) fonts.set(name, await pdf.embedFont(name));
    return fonts.get(name);
  };

  let droppedCharacters = 0;
  for (const edit of edits) {
    const page = pages[edit.page - 1];
    if (!page) {
      throw new ProcessingError(
        'PAGE_OUT_OF_RANGE',
        `This PDF has ${pages.length} page${pages.length === 1 ? '' : 's'}; an edit was placed on page ${edit.page}.`
      );
    }
    const g = geometry(page);
    if (edit.type === 'rect') {
      const shown = fractionToShown(g, edit);
      const box = rectToUser(g, shown);
      page.drawRectangle({
        ...box,
        color: colour(edit.fill) ?? undefined,
        borderColor: colour(edit.stroke) ?? undefined,
        borderWidth: colour(edit.stroke) ? 1.5 : 0,
        opacity: edit.opacity ?? 1,
        borderOpacity: edit.opacity ?? 1,
      });
    } else if (edit.type === 'text') {
      const font = await fontFor(edit.font, edit.bold);
      const { kept, dropped } = splitWritable(font, edit.text);
      droppedCharacters += dropped;
      const size = edit.size;
      const lineHeight = size * 1.2;
      kept.split('\n').forEach((line, index) => {
        if (!line) return;
        const origin = textOrigin(
          g,
          edit.x * g.width,
          edit.y * g.height + size * 0.8 + index * lineHeight
        );
        page.drawText(line, {
          x: origin.x,
          y: origin.y,
          size,
          font,
          color: colour(edit.color, rgb(0, 0, 0)),
          rotate: origin.rotate,
        });
      });
    }
  }
  await onProgress?.(80);

  const filePath = path.join(workDir, 'edited.pdf');
  await fs.writeFile(filePath, await pdf.save());
  const notes = [`${edits.length} change${edits.length === 1 ? '' : 's'} added.`];
  if (droppedCharacters > 0) {
    notes.push(
      `${droppedCharacters} character${droppedCharacters === 1 ? '' : 's'} could not be written with the built-in fonts and ${droppedCharacters === 1 ? 'was' : 'were'} left out.`
    );
  }
  return {
    engine: 'pdf-lib',
    fidelity: { gate: 'report', notes },
    outputs: [
      {
        path: filePath,
        name: withExtension(input.name, '.pdf'),
        mimeType: 'application/pdf',
        pageCount: pages.length,
      },
    ],
  };
}

/** Sets one field from the value the user gave; returns false when the value does not fit. */
function fillField(field, value) {
  const kind = field.constructor.name;
  if (kind === 'PDFTextField') {
    const text = String(value ?? '');
    const max = field.getMaxLength();
    field.setText(max !== undefined ? text.slice(0, max) : text);
    return true;
  }
  if (kind === 'PDFCheckBox') {
    if (value === true || value === 'true' || value === 'on') field.check();
    else field.uncheck();
    return true;
  }
  if (kind === 'PDFRadioGroup' || kind === 'PDFDropdown') {
    if (value === '' || value === null) {
      field.clear();
      return true;
    }
    if (!field.getOptions().includes(String(value))) return false;
    field.select(String(value));
    return true;
  }
  if (kind === 'PDFOptionList') {
    const values = (Array.isArray(value) ? value : [value]).map(String);
    if (!values.every((v) => field.getOptions().includes(v))) return false;
    field.select(values);
    return true;
  }
  return false; // signatures and buttons are not filled here
}

async function pdfForms({ inputs, options = {}, workDir, onProgress }) {
  const input = inputs[0];
  const pdf = await loadPdf(input);
  const form = pdf.getForm();
  const fields = new Map(form.getFields().map((field) => [field.getName(), field]));
  if (fields.size === 0) {
    throw new ProcessingError(
      'NO_FORM_FIELDS',
      `"${input.name}" has no form fields to fill. Use Edit PDF to add text instead.`
    );
  }

  const values = options.fields && typeof options.fields === 'object' ? options.fields : {};
  const problems = [];
  let filled = 0;
  for (const [name, value] of Object.entries(values)) {
    const field = fields.get(name);
    if (!field) problems.push(`"${name}" is not a field in this form.`);
    else if (field.isReadOnly()) problems.push(`"${name}" is read-only.`);
    else if (!fillField(field, value)) problems.push(`"${name}" does not accept that value.`);
    else filled += 1;
  }
  if (problems.length > 0) throw new ProcessingError('FORM_VALUE_INVALID', problems.join(' '));

  const font = await pdf.embedFont(StandardFonts.Helvetica);
  form.updateFieldAppearances(font);
  const flatten = options.flatten === 'yes';
  if (flatten) form.flatten({ updateFieldAppearances: false });
  await onProgress?.(80);

  const filePath = path.join(workDir, 'filled.pdf');
  await fs.writeFile(filePath, await pdf.save());
  return {
    engine: 'pdf-lib',
    fidelity: {
      gate: 'report',
      notes: [
        `${filled} field${filled === 1 ? '' : 's'} filled.`,
        flatten
          ? 'The answers are now part of the page and can no longer be changed.'
          : 'The form can still be changed in any PDF reader.',
      ],
    },
    outputs: [
      {
        path: filePath,
        name: withExtension(input.name, '.pdf'),
        mimeType: 'application/pdf',
        pageCount: pdf.getPageCount(),
      },
    ],
  };
}

module.exports = { editPdf, pdfForms, colour, loadPdf };
