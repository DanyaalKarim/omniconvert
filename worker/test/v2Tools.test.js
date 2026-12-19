/**
 * Phases 16–19 processors: PDF → Office, OCR, PDF/A, HTML → PDF, Edit, Forms, Redact, Compare,
 * Scan, Markdown, Organize, Page numbers, Watermark, Repair, Crop and Workflows.
 * Every result is read back (pdf.js text, pdf-lib structure, the ZIP inside Office files).
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import sharp from 'sharp';
import { PDFDocument, PDFName, degrees } from 'pdf-lib';
import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import { createPdfToOffice } from '../src/processors/pdfToOffice.js';
import { ocrPdf } from '../src/processors/ocrPdf.js';
import { closeOcr } from '../src/engines/ocr.js';
import { createGotenbergTools } from '../src/processors/gotenbergTools.js';
import { editPdf, pdfForms } from '../src/processors/editPdf.js';
import { redactPdf, parseTerms } from '../src/processors/redactPdf.js';
import { comparePdf } from '../src/processors/comparePdf.js';
import { scanToPdf } from '../src/processors/scanToPdf.js';
import { pdfToMarkdown } from '../src/processors/pdfToMarkdown.js';
import {
  organizePdf,
  pageNumbers,
  watermarkPdf,
  repairPdf,
  cropPdf,
  numberText,
} from '../src/processors/pageTools.js';
import { createProcessors } from '../src/processors/index.js';
import { openDocument, pageText, renderPage } from '../src/engines/pdfjs.js';
import { makePdf, reportPdf, scannedPdf, fakeGotenberg } from './helpers.mjs';

let workDir;
beforeEach(async () => {
  workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-v2-'));
});
afterEach(async () => {
  await fs.rm(workDir, { recursive: true, force: true });
});
afterAll(() => closeOcr());

async function write(name, bytes, mimeType = 'application/pdf') {
  const filePath = path.join(workDir, `in-${Math.random().toString(36).slice(2)}-${name}`);
  await fs.writeFile(filePath, bytes);
  return { path: filePath, name, mimeType };
}

/** The text of every page, as read by pdf.js. */
async function texts(filePath) {
  const doc = await openDocument({ path: filePath, name: 'x.pdf' });
  try {
    const pages = [];
    for (let number = 1; number <= doc.pdf.numPages; number += 1) {
      const page = await doc.pdf.getPage(number);
      pages.push(
        (await pageText(doc, page)).items
          .map((item) => item.str)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
      );
    }
    return pages;
  } finally {
    await doc.close();
  }
}

const load = async (filePath) =>
  PDFDocument.load(await fs.readFile(filePath), { updateMetadata: false });

async function formPdf() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  const form = doc.getForm();
  form.createTextField('name').addToPage(page, { x: 50, y: 300, width: 200, height: 24 });
  form.createCheckBox('agree').addToPage(page, { x: 50, y: 250, width: 16, height: 16 });
  const colour = form.createDropdown('colour');
  colour.addOptions(['Red', 'Blue']);
  colour.addToPage(page, { x: 50, y: 200, width: 120, height: 24 });
  return Buffer.from(await doc.save());
}

// --- Phase 16 --------------------------------------------------------------------------------

describe('PDF → Office (T18–T20, best effort)', () => {
  it('rebuilds headings, lists and a real table in Word', async () => {
    const result = await createPdfToOffice('word')({
      inputs: [await write('report.pdf', await reportPdf())],
      options: { mode: 'editable' },
      workDir,
    });
    expect(result.fidelity.gate).toBe('best-effort');
    expect(result.outputs[0].name).toBe('report.docx');
    const zip = await JSZip.loadAsync(await fs.readFile(result.outputs[0].path));
    const xml = await zip.file('word/document.xml').async('string');
    expect(xml).toContain('<w:tbl>');
    expect(xml).toContain('Heading1');
    expect(xml).toContain('Region');
    expect(xml).toContain('<w:pageBreakBefore/>');
  });

  it('keeps every page as a picture in exact mode', async () => {
    const result = await createPdfToOffice('word')({
      inputs: [await write('report.pdf', await reportPdf())],
      options: { mode: 'exact' },
      workDir,
    });
    const zip = await JSZip.loadAsync(await fs.readFile(result.outputs[0].path));
    expect(
      Object.keys(zip.files).filter((name) => name.startsWith('word/media/') && !name.endsWith('/'))
    ).toHaveLength(2);
  });

  it('puts table numbers in Excel cells as numbers, one sheet per page', async () => {
    const result = await createPdfToOffice('excel')({
      inputs: [await write('report.pdf', await reportPdf())],
      options: { sheets: 'per-page' },
      workDir,
    });
    const zip = await JSZip.loadAsync(await fs.readFile(result.outputs[0].path));
    const workbook = await zip.file('xl/workbook.xml').async('string');
    expect(workbook.match(/<sheet /g)).toHaveLength(2);
    const sheet = await zip.file('xl/worksheets/sheet1.xml').async('string');
    expect(sheet).toMatch(/<c r="B\d+"[^>]*><v>1200<\/v>/);
  });

  it('makes one slide per page, with the page text in the notes', async () => {
    const result = await createPdfToOffice('powerpoint')({
      inputs: [await write('report.pdf', await reportPdf())],
      workDir,
    });
    const zip = await JSZip.loadAsync(await fs.readFile(result.outputs[0].path));
    expect(
      Object.keys(zip.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    ).toHaveLength(2);
    const notes = Object.keys(zip.files).filter(
      (name) => name.startsWith('ppt/notesSlides/') && name.endsWith('.xml')
    );
    expect(notes.length).toBe(2);
  });

  it('says so when a scanned PDF has no text for Excel', async () => {
    await expect(
      createPdfToOffice('excel')({ inputs: [await write('scan.pdf', await scannedPdf())], workDir })
    ).rejects.toMatchObject({ code: 'NO_TEXT_FOUND' });
  });
});

describe('OCR PDF (T21)', () => {
  it('adds invisible, searchable text to scanned pages and skips pages that have text', async () => {
    const input = await write('scan.pdf', await scannedPdf(['Invoice 2026', 'Total due 418.50']));
    const result = await ocrPdf({ inputs: [input], options: { pages: 'needed' }, workDir });
    expect(result.engine).toBe('tesseract');
    const [text] = await texts(result.outputs[0].path);
    expect(text).toMatch(/Invoice/);
    expect(text).toMatch(/418\.50/);

    const again = await ocrPdf({
      inputs: [{ ...result.outputs[0], name: 'searchable.pdf' }],
      options: { pages: 'needed' },
      workDir: await fs.mkdtemp(path.join(workDir, 'again-')),
    });
    expect(again.fidelity.notes.join(' ')).toMatch(/already/i);
  }, 60000);
});

describe('Gotenberg tools (T15, T22)', () => {
  async function pdfaBytes(part) {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    const xml = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>${part}</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description></rdf:RDF></x:xmpmeta>`;
    const stream = doc.context.stream(xml, { Type: 'Metadata', Subtype: 'XML' });
    doc.catalog.set(PDFName.of('Metadata'), doc.context.register(stream));
    return Buffer.from(await doc.save({ useObjectStreams: false }));
  }

  it('asks for the chosen PDF/A level and checks the result declares it', async () => {
    const gotenberg = fakeGotenberg([await pdfaBytes(2)]);
    const tools = createGotenbergTools({
      gotenbergUrl: 'http://g',
      fetchImpl: gotenberg.fetchImpl,
      retryDelaysMs: [],
    });
    const result = await tools.pdfToPdfa({
      inputs: [await write('contract.pdf', await makePdf([595]))],
      options: { conformance: '2b' },
      workDir,
    });
    expect(gotenberg.requests[0].url).toMatch(/\/forms\/pdfengines\/convert$/);
    expect(gotenberg.requests[0].fields.pdfa).toBe('PDF/A-2b');
    expect(result.outputs[0].name).toBe('contract.pdf');
  });

  it('refuses a result that does not declare PDF/A', async () => {
    const gotenberg = fakeGotenberg([await makePdf([595])]);
    const tools = createGotenbergTools({
      gotenbergUrl: 'http://g',
      fetchImpl: gotenberg.fetchImpl,
      retryDelaysMs: [],
    });
    await expect(
      tools.pdfToPdfa({
        inputs: [await write('a.pdf', await makePdf([595]))],
        options: {},
        workDir,
      })
    ).rejects.toMatchObject({ code: 'PDFA_NOT_CREATED' });
  });

  it('prints HTML with Chromium at the chosen paper size', async () => {
    const gotenberg = fakeGotenberg([await makePdf([595, 595])]);
    const tools = createGotenbergTools({
      gotenbergUrl: 'http://g',
      fetchImpl: gotenberg.fetchImpl,
      retryDelaysMs: [],
    });
    const result = await tools.htmlToPdf({
      inputs: [await write('page.html', '<!doctype html><h1>Hi</h1>', 'text/html')],
      options: { pageSize: 'letter', margin: 'none', orientation: 'landscape' },
      workDir,
    });
    const request = gotenberg.requests[0];
    expect(request.url).toMatch(/\/forms\/chromium\/convert\/html$/);
    expect(request.files[0].name).toBe('index.html');
    expect(request.fields).toMatchObject({
      paperWidth: '8.5',
      paperHeight: '11',
      marginTop: '0',
      landscape: 'true',
    });
    expect(result.outputs[0]).toMatchObject({ name: 'page.pdf', pageCount: 2 });
  });

  it('reports the Office engine as unavailable when Gotenberg is not set', async () => {
    const tools = createGotenbergTools({ gotenbergUrl: null });
    await expect(
      tools.pdfToPdfa({
        inputs: [await write('a.pdf', await makePdf([595]))],
        options: {},
        workDir,
      })
    ).rejects.toMatchObject({ code: 'OFFICE_ENGINE_UNAVAILABLE' });
  });
});

// --- Phase 17 --------------------------------------------------------------------------------

describe('Edit PDF (T23)', () => {
  it('writes text and boxes where they were placed, on the right page', async () => {
    const result = await editPdf({
      inputs: [await write('report.pdf', await reportPdf())],
      options: {
        edits: [
          {
            type: 'text',
            page: 2,
            x: 0.1,
            y: 0.5,
            text: 'Approved by Ada',
            size: 14,
            color: '#1d4ed8',
            font: 'serif',
            bold: true,
          },
          {
            type: 'rect',
            page: 1,
            x: 0.05,
            y: 0.05,
            w: 0.3,
            h: 0.05,
            fill: '#ffffff',
            stroke: null,
            opacity: 1,
          },
        ],
      },
      workDir,
    });
    const pages = await texts(result.outputs[0].path);
    expect(pages[1]).toContain('Approved by Ada');
    expect(pages[0]).not.toContain('Approved');
  });

  it('refuses a change on a page the PDF does not have', async () => {
    await expect(
      editPdf({
        inputs: [await write('one.pdf', await makePdf([595]))],
        options: { edits: [{ type: 'text', page: 3, x: 0.1, y: 0.1, text: 'x', size: 12 }] },
        workDir,
      })
    ).rejects.toMatchObject({ code: 'PAGE_OUT_OF_RANGE' });
  });

  it('rewrites existing text, adds a picture and draws, also on a turned page', async () => {
    const source = await PDFDocument.create();
    const sheet = source.addPage([600, 800]);
    sheet.drawText('Old price 100', { x: 60, y: 700, size: 20 });
    source.addPage([600, 800]).setRotation(degrees(90));
    const png = await sharp({
      create: { width: 40, height: 20, channels: 3, background: '#00ff00' },
    })
      .png()
      .toBuffer();
    const image = `data:image/png;base64,${png.toString('base64')}`;
    const picture = { type: 'image', x: 0.5, y: 0.5, w: 0.2, h: 0.1, image };
    const line = {
      type: 'draw',
      points: [
        [0.1, 0.8],
        [0.9, 0.8],
      ],
      color: '#ff0000',
      width: 8,
    };
    const result = await editPdf({
      inputs: [await write('old.pdf', Buffer.from(await source.save()))],
      options: {
        edits: [
          {
            type: 'replace',
            page: 1,
            x: 0.1,
            y: 0.1,
            w: 0.25,
            h: 0.032,
            baseline: 0.125,
            text: 'New price 250',
            size: 20,
            color: '#000000',
            background: '#ffffff',
            font: 'sans',
            bold: false,
          },
          ...[1, 2].flatMap((page) => [
            { ...picture, page },
            { ...line, page },
          ]),
        ],
      },
      workDir,
    });
    expect((await texts(result.outputs[0].path))[0]).toContain('New price 250');
    expect(result.fidelity.notes.join(' ')).toMatch(/Redact PDF/);

    const doc = await openDocument({ path: result.outputs[0].path, name: 'out.pdf' });
    try {
      for (const number of [1, 2]) {
        const drawn = await renderPage(doc, await doc.pdf.getPage(number), { dpi: 72 });
        const { data, info } = await sharp(drawn.png).removeAlpha().raw().toBuffer({
          resolveWithObject: true,
        });
        const at = (x, y) => {
          const i = (Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * 3;
          return [...data.subarray(i, i + 3)];
        };
        expect(at(0.6, 0.55)).toEqual([0, 255, 0]);
        expect(at(0.45, 0.55)).toEqual([255, 255, 255]);
        expect(at(0.5, 0.8)).toEqual([255, 0, 0]);
      }
    } finally {
      await doc.close();
    }
  });

  it('refuses a picture it cannot read', async () => {
    await expect(
      editPdf({
        inputs: [await write('one.pdf', await makePdf([595]))],
        options: {
          edits: [
            {
              type: 'image',
              page: 1,
              x: 0,
              y: 0,
              w: 0.1,
              h: 0.1,
              image: 'data:image/png;base64,AAAA',
            },
          ],
        },
        workDir,
      })
    ).rejects.toMatchObject({ code: 'IMAGE_UNREADABLE' });
  });
});

describe('PDF Forms (T26)', () => {
  it('fills text, tick boxes and lists, and can lock the answers', async () => {
    const result = await pdfForms({
      inputs: [await write('form.pdf', await formPdf())],
      options: { fields: { name: 'Ada Lovelace', agree: true, colour: 'Blue' }, flatten: 'yes' },
      workDir,
    });
    const flat = await load(result.outputs[0].path);
    expect(flat.getForm().getFields()).toHaveLength(0);
    expect((await texts(result.outputs[0].path))[0]).toContain('Ada Lovelace');
  });

  it('keeps the form editable when not locking', async () => {
    const result = await pdfForms({
      inputs: [await write('form.pdf', await formPdf())],
      options: { fields: { name: 'Grace' }, flatten: 'no' },
      workDir,
    });
    const form = (await load(result.outputs[0].path)).getForm();
    expect(form.getTextField('name').getText()).toBe('Grace');
  });

  it('names fields and values it cannot use', async () => {
    await expect(
      pdfForms({
        inputs: [await write('form.pdf', await formPdf())],
        options: { fields: { colour: 'Green', nope: 'x' } },
        workDir,
      })
    ).rejects.toMatchObject({
      code: 'FORM_VALUE_INVALID',
      message: expect.stringContaining('"nope"'),
    });
  });

  it('says when a PDF has no form', async () => {
    await expect(
      pdfForms({
        inputs: [await write('plain.pdf', await makePdf([595]))],
        options: { fields: { a: 'b' } },
        workDir,
      })
    ).rejects.toMatchObject({ code: 'NO_FORM_FIELDS' });
  });
});

describe('Redact PDF (T25)', () => {
  it('parses search terms', () => {
    expect(parseTerms(' Jane Doe, 4111\nJANE DOE ,, ')).toEqual(['jane doe', '4111']);
  });

  it('removes the text for good on redacted pages, keeps other pages, and strips hidden data', async () => {
    const source = await PDFDocument.load(await reportPdf());
    source.setTitle('Secret project');
    source.setAuthor('Jane Doe');
    const input = await write('report.pdf', Buffer.from(await source.save()));
    const result = await redactPdf({
      inputs: [input],
      options: { terms: 'north', regions: [] },
      workDir,
    });
    const pages = await texts(result.outputs[0].path);
    expect(pages[0]).toBe('');
    expect(pages[1]).toContain('second page');
    expect(pages.join(' ').toLowerCase()).not.toContain('north');
    const out = await load(result.outputs[0].path);
    expect(out.getTitle() ?? '').toBe('');
    expect(out.getAuthor() ?? '').toBe('');
    expect(result.fidelity.notes[0]).toMatch(/on page 1\./);
  });

  it('redacts drawn areas on the chosen page', async () => {
    const result = await redactPdf({
      inputs: [await write('report.pdf', await reportPdf())],
      options: { regions: [{ page: 2, x: 0, y: 0, w: 1, h: 0.3 }] },
      workDir,
    });
    const pages = await texts(result.outputs[0].path);
    expect(pages[0]).toContain('Region');
    expect(pages[1]).toBe('');
  });

  it('says when nothing matched and nothing was marked', async () => {
    await expect(
      redactPdf({
        inputs: [await write('r.pdf', await reportPdf())],
        options: { terms: 'zebra' },
        workDir,
      })
    ).rejects.toMatchObject({ code: 'NOTHING_TO_REDACT' });
  });
});

describe('Compare PDF (T24)', () => {
  it('reports added words and highlights the changed page', async () => {
    const result = await comparePdf({
      inputs: [
        await write('v1.pdf', await reportPdf()),
        await write(
          'v2.pdf',
          await reportPdf({ extraPageText: 'The second page closes the annual report early.' })
        ),
      ],
      workDir,
    });
    expect(result.fidelity.notes[0]).toBe('2 words added and 0 removed.');
    const [summary, highlighted] = await texts(result.outputs[0].path);
    expect(summary).toContain('Added on page 2');
    expect(highlighted).toContain('Changed: v2.pdf');
    expect(result.outputs[0].pageCount).toBe(2);
  });

  it('says the text is the same when it is', async () => {
    const bytes = await reportPdf();
    const result = await comparePdf({
      inputs: [await write('a.pdf', bytes), await write('b.pdf', bytes)],
      workDir,
    });
    expect((await texts(result.outputs[0].path))[0]).toContain(
      'The text of both files is the same.'
    );
  });
});

// --- Phase 18 --------------------------------------------------------------------------------

describe('Scan to PDF (T27)', () => {
  it('turns photos into clean black-and-white pages, upright', async () => {
    const photo = await sharp({
      create: { width: 1200, height: 1600, channels: 3, background: '#d8d2c4' },
    })
      .composite([
        {
          input: Buffer.from(
            '<svg width="800" height="200"><text x="20" y="120" font-size="90">Receipt</text></svg>'
          ),
          top: 300,
          left: 100,
        },
      ])
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const result = await scanToPdf({
      inputs: [
        await write('IMG_1.jpg', photo, 'image/jpeg'),
        await write('IMG_2.jpg', photo, 'image/jpeg'),
      ],
      options: { colour: 'bw', enhance: 'auto', pageSize: 'a4' },
      workDir,
    });
    expect(result.outputs[0].name).toMatch(/^omniconvert-scan-.*\.pdf$/);
    expect(result.outputs[0].pageCount).toBe(2);
  });

  it('refuses a file that is not an image', async () => {
    await expect(
      scanToPdf({
        inputs: [await write('x.jpg', Buffer.from('nope'), 'image/jpeg')],
        options: {},
        workDir,
      })
    ).rejects.toMatchObject({ code: 'IMAGE_UNREADABLE' });
  });
});

describe('PDF → Markdown (T28)', () => {
  it('writes headings, lists and a pipe table', async () => {
    const result = await pdfToMarkdown({
      inputs: [await write('report.pdf', await reportPdf())],
      options: { pageBreaks: 'yes' },
      workDir,
    });
    expect(result.outputs[0]).toMatchObject({ name: 'report.md', mimeType: 'text/markdown' });
    const markdown = await fs.readFile(result.outputs[0].path, 'utf8');
    expect(markdown).toMatch(/^# /m);
    expect(markdown).toMatch(/^- /m);
    expect(markdown).toMatch(/^\| Region \|/m);
    expect(markdown).toMatch(/^\| --- \|/m);
    expect(markdown).toContain('\n---\n');
  });
});

// --- Phase 19: remaining v1 tools ------------------------------------------------------------

describe('Organize PDF (T09)', () => {
  it('reorders, repeats, removes and turns pages', async () => {
    const result = await organizePdf({
      inputs: [await write('three.pdf', await makePdf([300, 400, 500]))],
      options: {
        pages: [
          { source: 3, rotate: 90 },
          { source: 1, rotate: 0 },
          { source: 1, rotate: 0 },
        ],
      },
      workDir,
    });
    const out = await load(result.outputs[0].path);
    expect(out.getPages().map((page) => page.getWidth())).toEqual([500, 300, 300]);
    expect(out.getPage(0).getRotation().angle).toBe(90);
    expect(result.fidelity.notes[0]).toBe('3 pages in the new file, 1 removed.');
  });

  it('refuses a page the PDF does not have', async () => {
    await expect(
      organizePdf({
        inputs: [await write('one.pdf', await makePdf([300]))],
        options: { pages: [{ source: 2, rotate: 0 }] },
        workDir,
      })
    ).rejects.toMatchObject({ code: 'PAGE_OUT_OF_RANGE' });
  });
});

describe('Page numbers (T10)', () => {
  it('formats numbers', () => {
    expect(numberText('n', 3, 9)).toBe('3');
    expect(numberText('page-n', 3, 9)).toBe('Page 3');
    expect(numberText('n-of-total', 3, 9)).toBe('3 of 9');
  });

  it('numbers every page but the first, starting where asked', async () => {
    const result = await pageNumbers({
      inputs: [await write('three.pdf', await makePdf([595, 595, 595]))],
      options: { format: 'n-of-total', firstPage: 'skip', start: '1', position: 'bottom-right' },
      workDir,
    });
    expect(await texts(result.outputs[0].path)).toEqual(['', '1 of 2', '2 of 2']);
  });

  it('writes upright numbers on turned pages', async () => {
    const doc = await PDFDocument.load(await makePdf([595]));
    doc.getPage(0).setRotation(degrees(90));
    const result = await pageNumbers({
      inputs: [await write('turned.pdf', Buffer.from(await doc.save()))],
      options: {},
      workDir,
    });
    const check = await openDocument({ path: result.outputs[0].path, name: 'x' });
    const { items, width } = await pageText(check, await check.pdf.getPage(1));
    await check.close();
    expect(items[0]).toMatchObject({ str: '1', vertical: false });
    expect(Math.abs(items[0].x + items[0].width / 2 - width / 2)).toBeLessThan(5);
  });
});

describe('Watermark (T11)', () => {
  it('stamps the text on every page, centred or tiled', async () => {
    for (const layout of ['center', 'tiled']) {
      const result = await watermarkPdf({
        inputs: [await write('two.pdf', await makePdf([595, 595]))],
        options: {
          text: 'CONFIDENTIAL',
          layout,
          angle: 'diagonal',
          opacity: 'light',
          colour: 'red',
        },
        workDir: await fs.mkdtemp(path.join(workDir, `${layout}-`)),
      });
      const pages = await texts(result.outputs[0].path);
      expect(pages.every((text) => text.includes('CONFIDENTIAL'))).toBe(true);
      if (layout === 'tiled') expect(pages[0].split('CONFIDENTIAL').length).toBeGreaterThan(4);
    }
  });

  it('refuses text the built-in fonts cannot draw', async () => {
    await expect(
      watermarkPdf({
        inputs: [await write('a.pdf', await makePdf([595]))],
        options: { text: 'خفیہ' },
        workDir,
      })
    ).rejects.toMatchObject({ code: 'WATERMARK_TEXT_INVALID' });
  });
});

describe('Repair PDF (T16)', () => {
  it('rebuilds a file whose cross-reference table is broken', async () => {
    const good = Buffer.from(await makePdf([300, 400]));
    const text = good.toString('latin1');
    const damaged = Buffer.from(text.replace(/startxref\s+\d+/, 'startxref\n999999'), 'latin1');
    const result = await repairPdf({ inputs: [await write('broken.pdf', damaged)], workDir });
    expect(result.outputs[0].pageCount).toBe(2);
    expect((await load(result.outputs[0].path)).getPageCount()).toBe(2);
  });

  it('gives up clearly on something that is not a PDF at all', async () => {
    await expect(
      repairPdf({
        inputs: [await write('junk.pdf', Buffer.from('%PDF-1.7 nothing here'))],
        workDir,
      })
    ).rejects.toMatchObject({ code: 'PDF_UNREPAIRABLE' });
  });
});

describe('Crop PDF (T17)', () => {
  it('sets the crop box from the drawn area, on every page or the first only', async () => {
    const result = await cropPdf({
      inputs: [await write('two.pdf', await makePdf([600, 600]))],
      options: { area: { x: 0.1, y: 0.2, w: 0.5, h: 0.4 }, apply: 'first' },
      workDir,
    });
    const out = await load(result.outputs[0].path);
    const box = out.getPage(0).getCropBox();
    expect(Math.round(box.width)).toBe(300);
    expect(Math.round(box.x)).toBe(60);
    expect(Math.round(out.getPage(1).getCropBox().width)).toBe(600);
    expect(result.fidelity.notes[0]).toBe('Only the first page was cropped.');
  });
});

describe('Workflows (T29)', () => {
  it('runs each step on what the step before produced', async () => {
    const processors = createProcessors();
    const result = await processors.workflows({
      inputs: [
        await write('a.pdf', await makePdf([595])),
        await write('b.pdf', await makePdf([595, 595])),
      ],
      options: {
        steps: [
          { tool: 'merge-pdf', options: {} },
          { tool: 'page-numbers', options: { format: 'page-n' } },
          { tool: 'watermark-pdf', options: { text: 'DRAFT' } },
        ],
      },
      workDir,
    });
    expect(result.engine).toMatch(/^workflow/);
    expect(result.outputs).toHaveLength(1);
    const pages = await texts(result.outputs[0].path);
    expect(pages).toHaveLength(3);
    expect(pages[2]).toContain('Page 3');
    expect(pages[2]).toContain('DRAFT');
  });

  it('works file by file when there is no Merge, and may end with a non-PDF tool', async () => {
    const processors = createProcessors();
    const result = await processors.workflows({
      inputs: [await write('a.pdf', await reportPdf()), await write('b.pdf', await reportPdf())],
      options: {
        steps: [
          { tool: 'page-numbers', options: {} },
          { tool: 'pdf-to-markdown', options: {} },
        ],
      },
      workDir,
    });
    expect(result.outputs[0].mimeType).toBe('application/zip');
  });

  it('stops when a step in the middle does not give a PDF', async () => {
    const processors = createProcessors();
    await expect(
      processors.workflows({
        inputs: [await write('a.pdf', await reportPdf())],
        options: {
          steps: [
            { tool: 'pdf-to-markdown', options: {} },
            { tool: 'page-numbers', options: {} },
          ],
        },
        workDir,
      })
    ).rejects.toMatchObject({ code: 'WORKFLOW_STEP_INVALID' });
  });

  it('registers every live tool', () => {
    expect(Object.keys(createProcessors())).toHaveLength(32);
  });
});
