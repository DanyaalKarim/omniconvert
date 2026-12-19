/**
 * server/src/config/structured.js
 * Shapes of the "structured" tool options: settings made on the page itself in the website's
 * editors (areas drawn on pages, text placed on them, form answers, page order, workflow steps).
 * Positions are fractions of the page as shown (0–1), so they do not depend on zoom.
 * Everything is checked here before a task is queued; nothing else reaches the worker.
 */

const { z } = require('zod');

const MAX_PAGE = 10000;
const page = z.number().int().min(1).max(MAX_PAGE);
const fraction = z.number().min(0).max(1);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** A box inside the page: it may not reach past the edges (a little rounding is allowed). */
const box = z
  .object({ x: fraction, y: fraction, w: z.number().gt(0).max(1), h: z.number().gt(0).max(1) })
  .refine((b) => b.x + b.w <= 1.001 && b.y + b.h <= 1.001, 'The area must stay inside the page.');

const textEdit = z
  .object({
    type: z.literal('text'),
    page,
    x: fraction,
    y: fraction,
    text: z.string().min(1).max(2000),
    size: z.number().min(6).max(96),
    color: hex.default('#000000'),
    font: z.enum(['sans', 'serif', 'mono']).default('sans'),
    bold: z.boolean().default(false),
  })
  .strict();

const rectEdit = z
  .object({
    type: z.literal('rect'),
    page,
    x: fraction,
    y: fraction,
    w: z.number().gt(0).max(1),
    h: z.number().gt(0).max(1),
    fill: hex.nullable().default(null),
    stroke: hex.nullable().default(null),
    opacity: z.number().min(0.05).max(1).default(1),
  })
  .strict()
  .refine((r) => r.fill !== null || r.stroke !== null, 'A box needs a fill or an outline.');

/** Existing text covered with the page's colour and written again (empty text: only covered). */
const replaceEdit = z
  .object({
    type: z.literal('replace'),
    page,
    x: fraction,
    y: fraction,
    w: z.number().gt(0).max(1),
    h: z.number().gt(0).max(1),
    /** Where the line of text sits, as a fraction of the page height. */
    baseline: fraction,
    text: z.string().max(2000),
    size: z.number().min(2).max(200),
    color: hex.default('#000000'),
    background: hex.default('#ffffff'),
    font: z.enum(['sans', 'serif', 'mono']).default('sans'),
    bold: z.boolean().default(false),
  })
  .strict();

const imageEdit = z
  .object({
    type: z.literal('image'),
    page,
    x: fraction,
    y: fraction,
    w: z.number().gt(0).max(1),
    h: z.number().gt(0).max(1),
    image: z
      .string()
      .max(200_000, 'The picture is too large.')
      .regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/, 'Use a JPG or PNG picture.'),
  })
  .strict();

/** A pen line through points on the page; `width` is in points. */
const drawEdit = z
  .object({
    type: z.literal('draw'),
    page,
    points: z
      .array(z.tuple([fraction, fraction]))
      .min(2)
      .max(2000),
    color: hex.default('#000000'),
    width: z.number().min(0.5).max(20).default(2),
  })
  .strict();

const SCHEMAS = Object.freeze({
  // T23 Edit PDF (sealed: it can carry pictures and the document's own words)
  edits: z
    .array(z.discriminatedUnion('type', [textEdit, rectEdit, replaceEdit, imageEdit, drawEdit]))
    .min(1, 'Add at least one change.')
    .max(500),
  // T26 PDF Forms: field name → text, ticked or not, or chosen options
  fields: z
    .record(
      z.string().min(1).max(300),
      z.union([z.string().max(5000), z.boolean(), z.array(z.string().max(500)).max(100)])
    )
    .refine((value) => Object.keys(value).length <= 1000, 'Too many fields.'),
  // T25 Redact PDF
  regions: z.array(box.and(z.object({ page }))).max(1000),
  // T17 Crop PDF: at least 5% of the page each way
  area: box.refine((b) => b.w >= 0.05 && b.h >= 0.05, 'The crop area is too small.'),
  // T09 Organize PDF: the new order; a page may appear twice or not at all
  pages: z
    .array(
      z
        .object({
          source: page,
          rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default(0),
        })
        .strict()
    )
    .min(1, 'Keep at least one page.')
    .max(MAX_PAGE),
  // T29 Workflows: tools and their options; each step is checked again as that tool's options
  // T30 Sign PDF: the signature picture (PNG/JPEG data URL, made in the browser) and where it
  // goes. Sealed like a password: it is never stored with the task.
  signature: z
    .object({
      image: z
        .string()
        .max(150_000, 'The signature picture is too large.')
        .regex(
          /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/,
          'Draw, type or upload your signature.'
        ),
      placements: z
        .array(box.and(z.object({ page })))
        .min(1, 'Place your signature on a page.')
        .max(50),
    })
    .strict(),
  steps: z
    .array(
      z
        .object({
          tool: z.string().max(40),
          options: z.record(z.string(), z.unknown()).default({}),
        })
        .strict()
    )
    .min(1, 'Add at least one step.')
    .max(8, 'A workflow can have at most 8 steps.'),
});

/** Largest structured value accepted, as JSON (a few hundred edits fit easily). */
const MAX_STRUCTURED_BYTES = 200_000;
/** Edit PDF may carry several pictures (the API accepts 1 MB of JSON in all). */
const MAX_EDITS_BYTES = 600_000;

module.exports = { SCHEMAS, MAX_STRUCTURED_BYTES, MAX_EDITS_BYTES };
