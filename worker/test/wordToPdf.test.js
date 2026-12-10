import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createWordToPdf, CONVERSION_FIELDS } from '../src/processors/wordToPdf.js';
import { makeDocx } from './fixtures/makeDocx.mjs';
import { pdfWithFonts } from './helpers.mjs';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Stand-in for Gotenberg: answers with the given responses in turn and records the requests. */
function fakeGotenberg(responses) {
  const requests = [];
  const fetchImpl = async (url, init) => {
    const fields = {};
    const files = [];
    for (const [key, value] of init.body.entries()) {
      if (typeof value === 'string') fields[key] = value;
      else files.push({ field: key, name: value.name, size: value.size });
    }
    requests.push({ url, fields, files, signal: init.signal });
    const next = responses[Math.min(requests.length - 1, responses.length - 1)];
    if (next instanceof Error) throw next;
    return typeof next === 'number'
      ? new Response('engine error', { status: next })
      : new Response(next, { status: 200, headers: { 'Content-Type': 'application/pdf' } });
  };
  return { fetchImpl, requests };
}

describe('Word to PDF (T12, CR-11)', () => {
  let workDir;
  const write = async (name, buffer, mimeType = DOCX) => {
    const filePath = path.join(workDir, name);
    await fs.writeFile(filePath, buffer);
    return { path: filePath, name, mimeType };
  };

  beforeEach(async () => {
    workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'word-test-'));
  });
  afterEach(() => fs.rm(workDir, { recursive: true, force: true }));

  it('sends the document to Gotenberg with lossless images and bookmarks', async () => {
    const gotenberg = fakeGotenberg([await pdfWithFonts(2, ['Carlito', 'Caladea-Bold'])]);
    const convert = createWordToPdf({
      gotenbergUrl: 'http://gotenberg:3000/',
      fetchImpl: gotenberg.fetchImpl,
    });
    const controller = new AbortController();
    const result = await convert({
      inputs: [await write('Quarterly report.docx', await makeDocx({ pages: 2 }))],
      workDir,
      signal: controller.signal,
    });

    const [request] = gotenberg.requests;
    expect(request.url).toBe('http://gotenberg:3000/forms/libreoffice/convert');
    expect(request.fields).toEqual(CONVERSION_FIELDS);
    expect(request.fields.losslessImageCompression).toBe('true');
    expect(request.files).toEqual([
      expect.objectContaining({ field: 'files', name: 'document.docx' }),
    ]);
    expect(request.signal).toBe(controller.signal);

    expect(result.engine).toBe('gotenberg-libreoffice');
    expect(result.outputs).toEqual([
      expect.objectContaining({
        name: 'Quarterly report.pdf',
        mimeType: 'application/pdf',
        pageCount: 2,
      }),
    ]);
    expect(result.fidelity).toMatchObject({
      gate: 'pass',
      documents: [{ name: 'Quarterly report.docx', pages: { expected: 2, actual: 2 } }],
      fontsSubstituted: [
        expect.objectContaining({ requested: 'Calibri', replacement: 'Carlito' }),
        expect.objectContaining({ requested: 'Cambria', replacement: 'Caladea' }),
      ],
    });
  });

  it('uses the right extension for DOC, ODT and RTF', async () => {
    const gotenberg = fakeGotenberg([await pdfWithFonts(1, [])]);
    const convert = createWordToPdf({ gotenbergUrl: 'http://g', fetchImpl: gotenberg.fetchImpl });
    for (const [name, mime] of [
      ['old.doc', 'application/msword'],
      ['open.odt', 'application/vnd.oasis.opendocument.text'],
      ['rich.rtf', 'application/rtf'],
    ]) {
      await convert({ inputs: [await write(name, Buffer.from('x'), mime)], workDir });
    }
    expect(gotenberg.requests.map((r) => r.files[0].name)).toEqual([
      'document.doc',
      'document.odt',
      'document.rtf',
    ]);
  });

  it('reports a file LibreOffice cannot read as DOCUMENT_UNREADABLE, without retrying', async () => {
    const gotenberg = fakeGotenberg([400]);
    const convert = createWordToPdf({ gotenbergUrl: 'http://g', fetchImpl: gotenberg.fetchImpl });
    await expect(
      convert({ inputs: [await write('locked.docx', Buffer.from('x'))], workDir })
    ).rejects.toMatchObject({
      code: 'DOCUMENT_UNREADABLE',
      message: '"locked.docx" could not be converted. It may be password-protected or damaged.',
    });
    expect(gotenberg.requests).toHaveLength(1);
  });

  it('retries while the engine is busy or restarting, then succeeds', async () => {
    const gotenberg = fakeGotenberg([
      503,
      new TypeError('fetch failed'),
      await pdfWithFonts(1, []),
    ]);
    const convert = createWordToPdf({
      gotenbergUrl: 'http://g',
      fetchImpl: gotenberg.fetchImpl,
      retryDelaysMs: [1, 1],
    });
    const result = await convert({ inputs: [await write('a.docx', Buffer.from('x'))], workDir });
    expect(gotenberg.requests).toHaveLength(3);
    expect(result.outputs[0].pageCount).toBe(1);
  });

  it('gives up with OFFICE_ENGINE_UNAVAILABLE when the engine stays down', async () => {
    const gotenberg = fakeGotenberg([503]);
    const convert = createWordToPdf({
      gotenbergUrl: 'http://g',
      fetchImpl: gotenberg.fetchImpl,
      retryDelaysMs: [1, 1],
    });
    await expect(
      convert({ inputs: [await write('a.docx', Buffer.from('x'))], workDir })
    ).rejects.toMatchObject({ code: 'OFFICE_ENGINE_UNAVAILABLE' });
    expect(gotenberg.requests).toHaveLength(3);

    const unconfigured = createWordToPdf({ gotenbergUrl: null });
    await expect(
      unconfigured({ inputs: [await write('b.docx', Buffer.from('x'))], workDir })
    ).rejects.toMatchObject({ code: 'OFFICE_ENGINE_UNAVAILABLE' });
  });

  it('packs a Premium batch into one ZIP of PDFs', async () => {
    const gotenberg = fakeGotenberg([await pdfWithFonts(1, [])]);
    const convert = createWordToPdf({ gotenbergUrl: 'http://g', fetchImpl: gotenberg.fetchImpl });
    const result = await convert({
      inputs: [
        await write('Letter.docx', await makeDocx()),
        await write('letter.docx', await makeDocx()),
        await write('Notes.docx', await makeDocx()),
      ],
      workDir,
      now: new Date(Date.UTC(2026, 11, 10, 9, 5)),
    });
    expect(result.outputs).toEqual([
      expect.objectContaining({
        name: 'omniconvert-word-to-pdf-20261210-0905.zip',
        mimeType: 'application/zip',
      }),
    ]);
    const zip = await JSZip.loadAsync(await fs.readFile(result.outputs[0].path));
    expect(Object.keys(zip.files).sort()).toEqual(['Letter.pdf', 'Notes.pdf', 'letter (2).pdf']);
    expect(result.fidelity.documents).toHaveLength(3);
  });
});
