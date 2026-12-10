import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createOfficeToPdf, CONVERSION_FIELDS } from '../src/processors/officeToPdf.js';
import { createProcessors } from '../src/processors/index.js';
import { pdfWithFonts, fakeGotenberg } from './helpers.mjs';

const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The parts of a PPTX the fidelity gate reads: slide counts, theme fonts, slide text fonts. */
async function makePptx({ slides, hidden = 0, themeFont = 'Calibri', slideFont = null }) {
  const zip = new JSZip();
  zip.file(
    'docProps/app.xml',
    `<Properties><Slides>${slides}</Slides><HiddenSlides>${hidden}</HiddenSlides></Properties>`
  );
  zip.file(
    'ppt/theme/theme1.xml',
    `<a:theme><a:fontScheme><a:majorFont><a:latin typeface="${themeFont}"/></a:majorFont>` +
      `<a:minorFont><a:latin typeface="${themeFont}"/></a:minorFont></a:fontScheme></a:theme>`
  );
  for (let i = 1; i <= slides; i += 1) {
    const run = slideFont ? `<a:rPr><a:latin typeface="${slideFont}"/></a:rPr>` : '';
    zip.file(`ppt/slides/slide${i}.xml`, `<p:sld><a:r>${run}<a:t>Slide ${i}</a:t></a:r></p:sld>`);
  }
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function makeXlsx(fonts) {
  const zip = new JSZip();
  zip.file(
    'xl/styles.xml',
    `<styleSheet><fonts>${fonts.map((f) => `<font><sz val="11"/><name val="${f}"/></font>`).join('')}</fonts></styleSheet>`
  );
  zip.file('xl/workbook.xml', '<workbook/>');
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('PowerPoint and Excel to PDF (T13, T14, CR-11)', () => {
  let workDir;
  const write = async (name, buffer, mimeType) => {
    const filePath = path.join(workDir, name);
    await fs.writeFile(filePath, buffer);
    return { path: filePath, name, mimeType };
  };

  beforeEach(async () => {
    workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'office-test-'));
  });
  afterEach(() => fs.rm(workDir, { recursive: true, force: true }));

  it('converts a presentation: one page per visible slide passes the gate', async () => {
    const gotenberg = fakeGotenberg([await pdfWithFonts(4, ['Carlito'])]);
    const convert = createOfficeToPdf('powerpoint', {
      gotenbergUrl: 'http://g',
      fetchImpl: gotenberg.fetchImpl,
    });
    const result = await convert({
      inputs: [await write('Pitch deck.pptx', await makePptx({ slides: 5, hidden: 1 }), PPTX)],
      workDir,
    });
    expect(gotenberg.requests[0].files[0].name).toBe('document.pptx');
    expect(gotenberg.requests[0].fields).toEqual(CONVERSION_FIELDS);
    expect(result.outputs).toEqual([
      expect.objectContaining({ name: 'Pitch deck.pdf', pageCount: 4 }),
    ]);
    expect(result.fidelity.gate).toBe('pass');
    expect(result.fidelity.documents[0].pages).toEqual({ expected: 4, actual: 4, matches: true });
  });

  it('warns when slides went missing or a font was replaced by a different-width one', async () => {
    const gotenberg = fakeGotenberg([await pdfWithFonts(3, ['DejaVuSans'])]);
    const convert = createOfficeToPdf('powerpoint', {
      gotenbergUrl: 'http://g',
      fetchImpl: gotenberg.fetchImpl,
    });
    const result = await convert({
      inputs: [
        await write('Deck.pptx', await makePptx({ slides: 4, slideFont: 'Segoe UI' }), PPTX),
      ],
      workDir,
    });
    expect(result.fidelity.gate).toBe('warn');
    expect(result.fidelity.documents[0].pages.matches).toBe(false);
    expect(result.fidelity.fontsSubstituted.map((font) => font.requested)).toEqual(
      expect.arrayContaining(['Segoe UI'])
    );
  });

  it('converts a spreadsheet, fitting each sheet on one page when asked', async () => {
    const gotenberg = fakeGotenberg([await pdfWithFonts(2, ['Carlito'])]);
    const convert = createOfficeToPdf('excel', {
      gotenbergUrl: 'http://g',
      fetchImpl: gotenberg.fetchImpl,
    });
    const result = await convert({
      inputs: [await write('Budget 2027.xlsx', await makeXlsx(['Calibri']), XLSX)],
      options: { layout: 'fit-sheet' },
      workDir,
    });
    expect(gotenberg.requests[0].files[0].name).toBe('document.xlsx');
    expect(gotenberg.requests[0].fields).toEqual({
      ...CONVERSION_FIELDS,
      singlePageSheets: 'true',
    });
    expect(result.outputs[0]).toEqual(expect.objectContaining({ name: 'Budget 2027.pdf' }));
    // Pages depend on print settings, so only fonts are compared; Calibri → Carlito passes.
    expect(result.fidelity.gate).toBe('pass');
    expect(result.fidelity.documents[0].pages.expected).toBeNull();
  });

  it('keeps the file’s own print layout by default', async () => {
    const gotenberg = fakeGotenberg([await pdfWithFonts(1, [])]);
    const convert = createOfficeToPdf('excel', {
      gotenbergUrl: 'http://g',
      fetchImpl: gotenberg.fetchImpl,
    });
    await convert({
      inputs: [await write('a.xlsx', await makeXlsx([]), XLSX)],
      options: { layout: 'print' },
      workDir,
    });
    expect(gotenberg.requests[0].fields.singlePageSheets).toBeUndefined();
  });

  it('names the tool in the "engine unavailable" message', async () => {
    const convert = createOfficeToPdf('excel', { gotenbergUrl: null });
    await expect(
      convert({ inputs: [await write('a.xlsx', await makeXlsx([]), XLSX)], workDir })
    ).rejects.toMatchObject({
      code: 'OFFICE_ENGINE_UNAVAILABLE',
      message: expect.stringContaining('Excel conversion'),
    });
  });

  it('refuses a file type that belongs to another Office tool', async () => {
    const convert = createOfficeToPdf('excel', {
      gotenbergUrl: 'http://g',
      fetchImpl: fakeGotenberg([]).fetchImpl,
    });
    await expect(
      convert({ inputs: [await write('deck.pptx', await makePptx({ slides: 1 }), PPTX)], workDir })
    ).rejects.toMatchObject({ code: 'DOCUMENT_UNREADABLE' });
  });

  it('registers all three Office tools', () => {
    const processors = createProcessors({ gotenbergUrl: 'http://g' });
    for (const slug of ['word-to-pdf', 'excel-to-pdf', 'powerpoint-to-pdf']) {
      expect(typeof processors[slug]).toBe('function');
    }
  });
});
