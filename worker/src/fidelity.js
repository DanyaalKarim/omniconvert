/**
 * worker/src/fidelity.js
 * Office → PDF fidelity gate (SRS FR-T12-03, FR-T12-04, CR-11; FR-T13-02, FR-T14-03).
 *   Before: read what the document itself says — page count (as last saved by Word or
 *           LibreOffice) and the fonts its text actually asks for.
 *   After:  read the PDF — real page count and the fonts embedded.
 * The two are compared and the result is stored with the task. Archives are read entry by
 * entry with a size cap; nothing in the document is ever executed.
 */

const fs = require('fs/promises');
const JSZip = require('jszip');
const { PDFDocument, PDFDict, PDFName } = require('pdf-lib');

const MAX_XML_BYTES = 20 * 1024 * 1024; // one XML part; anything larger is skipped, not read

/** Microsoft fonts and their metric-compatible open replacements (same widths → same layout). */
const METRIC_COMPATIBLE = Object.freeze({
  calibri: 'Carlito',
  cambria: 'Caladea',
  arial: 'Liberation Sans',
  helvetica: 'Liberation Sans',
  timesnewroman: 'Liberation Serif',
  times: 'Liberation Serif',
  couriernew: 'Liberation Mono',
  courier: 'Liberation Mono',
  arialnarrow: 'Liberation Sans Narrow',
});

/** "Times New Roman,Bold" / "TimesNewRomanPS-BoldMT" → "timesnewroman" */
function fontKey(name) {
  return String(name)
    .replace(/^[A-Z]{6}\+/, '') // subset prefix in PDFs
    .split(/[,-]/)[0]
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .replace(/(psmt|ps|mt)$/, '');
}

async function readPart(zip, name) {
  const entry = zip.file(name);
  // JSZip exposes the uncompressed size only on this internal field.
  if (!entry || (entry._data?.uncompressedSize ?? 0) > MAX_XML_BYTES) return null;
  return entry.async('string');
}

const attrs = (xml, pattern) => [...xml.matchAll(pattern)].map((match) => match[1]);
const decodeXml = (text) =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

/** DOCX: page count from docProps/app.xml; fonts the text uses (runs, used styles, defaults). */
async function inspectDocx(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const app = (await readPart(zip, 'docProps/app.xml')) ?? '';
  const pagesMatch = app.match(/<Pages>(\d+)<\/Pages>/);

  const body = [];
  for (const name of Object.keys(zip.files)) {
    if (/^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(name)) {
      body.push((await readPart(zip, name)) ?? '');
    }
  }
  const text = body.join('\n');
  const styles = (await readPart(zip, 'word/styles.xml')) ?? '';
  const theme = (await readPart(zip, 'word/theme/theme1.xml')) ?? '';

  const fonts = new Set();
  const addRunFonts = (xml) => {
    for (const tag of xml.match(/<w:rFonts\b[^>]*>/g) ?? []) {
      for (const name of attrs(tag, /w:(?:ascii|hAnsi|cs)="([^"]+)"/g)) fonts.add(decodeXml(name));
      for (const ref of attrs(tag, /w:(?:asciiTheme|hAnsiTheme)="([^"]+)"/g)) {
        const which = ref.startsWith('major') ? 'majorFont' : 'minorFont';
        const block = theme.match(new RegExp(`<a:${which}>[\\s\\S]*?</a:${which}>`))?.[0] ?? '';
        const latin = block.match(/<a:latin typeface="([^"]+)"/)?.[1];
        if (latin) fonts.add(decodeXml(latin));
      }
    }
  };
  addRunFonts(text);

  // Styles: the document defaults, plus each style the text uses and the styles it is based on.
  addRunFonts(styles.match(/<w:docDefaults>[\s\S]*?<\/w:docDefaults>/)?.[0] ?? '');
  const styleBlocks = new Map(
    [...styles.matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g)].map(
      (match) => [match[1], match[2]]
    )
  );
  const pending = attrs(text, /<w:(?:pStyle|rStyle|tblStyle) w:val="([^"]+)"/g);
  const defaultParagraph = styles.match(
    /<w:style\b[^>]*w:type="paragraph"[^>]*w:default="1"[^>]*w:styleId="([^"]+)"/
  )?.[1];
  if (defaultParagraph) pending.push(defaultParagraph);
  const seen = new Set();
  while (pending.length > 0) {
    const id = pending.pop();
    if (seen.has(id) || !styleBlocks.has(id)) continue;
    seen.add(id);
    const block = styleBlocks.get(id);
    addRunFonts(block);
    const basedOn = block.match(/<w:basedOn w:val="([^"]+)"/)?.[1];
    if (basedOn) pending.push(basedOn);
  }

  return { expectedPages: pagesMatch ? Number(pagesMatch[1]) : null, requestedFonts: [...fonts] };
}

/** ODT: page count from meta.xml; fonts declared for the document. */
async function inspectOdt(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const meta = (await readPart(zip, 'meta.xml')) ?? '';
  const content = (await readPart(zip, 'content.xml')) ?? '';
  const pages = meta.match(/meta:page-count="(\d+)"/);
  const fonts = attrs(content, /<style:font-face\b[^>]*svg:font-family="([^"]+)"/g).map((name) =>
    decodeXml(name).replace(/^'|'$/g, '')
  );
  return { expectedPages: pages ? Number(pages[1]) : null, requestedFonts: [...new Set(fonts)] };
}

/** RTF: \nofpages from the info group; names from the font table. */
function inspectRtf(buffer) {
  const head = buffer.subarray(0, 256 * 1024).toString('latin1');
  const pages = head.match(/\\nofpages(\d+)/);
  const table = head.match(/\{\\fonttbl([\s\S]*?)\}\s*\}/)?.[1] ?? '';
  const fonts = [...table.matchAll(/\\f\d+[^ ;{}]*(?:\\[a-z]+-?\d* ?)*\s*([^;{}\\]+);/g)]
    .map((match) => match[1].trim())
    .filter(Boolean);
  return { expectedPages: pages ? Number(pages[1]) : null, requestedFonts: [...new Set(fonts)] };
}

/** The theme's heading and body fonts (Office themes name them for Latin text). */
function themeFonts(theme) {
  return ['majorFont', 'minorFont']
    .map(
      (which) => theme.match(new RegExp(`<a:${which}>[\\s\\S]*?<a:latin typeface="([^"]+)"`))?.[1]
    )
    .filter(Boolean)
    .map(decodeXml);
}

/**
 * PPTX: one page per visible slide (LibreOffice leaves hidden slides out), from
 * docProps/app.xml; fonts from the theme and the text runs of the slides.
 */
async function inspectPptx(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const app = (await readPart(zip, 'docProps/app.xml')) ?? '';
  const slides = app.match(/<Slides>(\d+)<\/Slides>/);
  const hidden = Number(app.match(/<HiddenSlides>(\d+)<\/HiddenSlides>/)?.[1] ?? 0);
  const fonts = new Set(themeFonts((await readPart(zip, 'ppt/theme/theme1.xml')) ?? ''));
  for (const name of Object.keys(zip.files)) {
    if (!/^ppt\/slides\/slide\d+\.xml$/.test(name)) continue;
    const slide = (await readPart(zip, name)) ?? '';
    for (const font of attrs(slide, /<a:latin typeface="([^"+][^"]*)"/g))
      fonts.add(decodeXml(font));
  }
  return {
    expectedPages: slides ? Number(slides[1]) - hidden : null,
    requestedFonts: [...fonts],
  };
}

/** XLSX: pages depend on print settings, so only the fonts are checked (xl/styles.xml). */
async function inspectXlsx(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const styles = (await readPart(zip, 'xl/styles.xml')) ?? '';
  const fonts = attrs(styles, /<font\b[\s\S]*?<name val="([^"]+)"/g).map(decodeXml);
  return { expectedPages: null, requestedFonts: [...new Set(fonts)] };
}

/**
 * ODP: one page per draw:page (a hidden page shows up as a page-count warning); ODS: fonts
 * only. Fonts from the declared font faces.
 */
async function inspectOpenDocument(buffer, type) {
  const zip = await JSZip.loadAsync(buffer);
  const content = (await readPart(zip, 'content.xml')) ?? '';
  const fonts = attrs(content, /<style:font-face\b[^>]*svg:font-family="([^"]+)"/g).map((name) =>
    decodeXml(name).replace(/^'|'$/g, '')
  );
  let expectedPages = null;
  if (type === 'odp') {
    const pages = content.match(/<draw:page\b[^>]*>/g) ?? [];
    expectedPages = pages.length > 0 ? pages.length : null;
  }
  return { expectedPages, requestedFonts: [...new Set(fonts)] };
}

/** What the source document expects. Never throws: an unreadable part just means "unknown". */
async function inspectDocument(filePath, type) {
  try {
    const buffer = await fs.readFile(filePath);
    if (type === 'docx') return await inspectDocx(buffer);
    if (type === 'odt') return await inspectOdt(buffer);
    if (type === 'rtf') return inspectRtf(buffer);
    if (type === 'pptx') return await inspectPptx(buffer);
    if (type === 'xlsx') return await inspectXlsx(buffer);
    if (type === 'ods' || type === 'odp') return await inspectOpenDocument(buffer, type);
  } catch {
    // fall through: LibreOffice may still convert it, and its own errors are reported then
  }
  return { expectedPages: null, requestedFonts: [] };
}

/** The real page count and the font names embedded in a PDF. */
async function inspectPdf(buffer) {
  const pdf = await PDFDocument.load(buffer, { updateMetadata: false });
  const fonts = new Set();
  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue;
    if (object.get(PDFName.of('Type'))?.toString() !== '/Font') continue;
    const baseFont = object.get(PDFName.of('BaseFont'));
    if (baseFont)
      fonts.add(
        baseFont
          .toString()
          .replace(/^\//, '')
          .replace(/^[A-Z]{6}\+/, '')
      );
  }
  return { pageCount: pdf.getPageCount(), fonts: [...fonts] };
}

/**
 * Compares the document's expectations with the PDF (FR-T12-04).
 * `gate` is 'pass', or 'warn' when the page count differs or a font was replaced by one that is
 * not metric-compatible (those are the cases where the layout may have moved).
 */
function compare(expected, actual) {
  const embeddedKeys = new Map(actual.fonts.map((name) => [fontKey(name), name]));
  const hasEmbedded = (key) =>
    [...embeddedKeys.keys()].some((embedded) => embedded.startsWith(key));

  const fontsSubstituted = [];
  for (const requested of expected.requestedFonts) {
    const key = fontKey(requested);
    if (!key || hasEmbedded(key)) continue;
    const compatible = METRIC_COMPATIBLE[key];
    const compatibleUsed = compatible && hasEmbedded(fontKey(compatible));
    fontsSubstituted.push({
      requested,
      replacement: compatibleUsed ? compatible : null,
      metricCompatible: Boolean(compatibleUsed),
    });
  }

  const pagesMatch = expected.expectedPages === null || expected.expectedPages === actual.pageCount;
  const layoutRisk = !pagesMatch || fontsSubstituted.some((font) => !font.metricCompatible);
  return {
    gate: layoutRisk ? 'warn' : 'pass',
    pages: { expected: expected.expectedPages, actual: actual.pageCount, matches: pagesMatch },
    fonts: { requested: expected.requestedFonts, embedded: actual.fonts },
    fontsSubstituted,
  };
}

module.exports = { inspectDocument, inspectPdf, compare, fontKey, METRIC_COMPATIBLE };
