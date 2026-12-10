import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { inspectDocument, inspectPdf, compare, fontKey } from '../src/fidelity.js';
import { makeDocx } from './fixtures/makeDocx.mjs';
import { pdfWithFonts } from './helpers.mjs';

async function tempFile(name, buffer) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fidelity-test-'));
  const filePath = path.join(dir, name);
  await fs.writeFile(filePath, buffer);
  return { filePath, cleanup: () => fs.rm(dir, { recursive: true, force: true }) };
}

describe('fidelity gate (FR-T12-03, FR-T12-04)', () => {
  it('normalises font names from documents and PDFs alike', () => {
    expect(fontKey('Times New Roman')).toBe('timesnewroman');
    expect(fontKey('ABCDEF+TimesNewRomanPS-BoldMT')).toBe('timesnewroman');
    expect(fontKey('Calibri,Bold')).toBe('calibri');
    expect(fontKey('Carlito-Italic')).toBe('carlito');
  });

  it('reads page count and the fonts the text actually uses from a DOCX', async () => {
    const { filePath, cleanup } = await tempFile(
      'a.docx',
      await makeDocx({ pages: 3, bodyFont: 'Georgia' })
    );
    const expected = await inspectDocument(filePath, 'docx');
    await cleanup();
    expect(expected.expectedPages).toBe(3);
    // Calibri (defaults), Cambria (Heading 1, used), Georgia (runs); not Papyrus (unused style)
    expect(expected.requestedFonts.sort()).toEqual(['Calibri', 'Cambria', 'Georgia']);
  });

  it('reads RTF page counts and font tables', async () => {
    const rtf = Buffer.from(
      '{\\rtf1\\ansi{\\fonttbl{\\f0\\froman\\fcharset0 Times New Roman;}{\\f1\\fswiss Arial;}}' +
        '{\\info{\\nofpages4}}\\f0 Hello}'
    );
    const { filePath, cleanup } = await tempFile('a.rtf', rtf);
    const expected = await inspectDocument(filePath, 'rtf');
    await cleanup();
    expect(expected).toEqual({ expectedPages: 4, requestedFonts: ['Times New Roman', 'Arial'] });
  });

  it('never throws on a damaged document', async () => {
    const { filePath, cleanup } = await tempFile('bad.docx', Buffer.from('PK\x03\x04 junk'));
    expect(await inspectDocument(filePath, 'docx')).toEqual({
      expectedPages: null,
      requestedFonts: [],
    });
    await cleanup();
  });

  it('passes when pages match and Microsoft fonts became their metric-compatible twins', async () => {
    const actual = await inspectPdf(await pdfWithFonts(3, ['Carlito', 'Caladea-Bold']));
    expect(actual.pageCount).toBe(3);
    const result = compare({ expectedPages: 3, requestedFonts: ['Calibri', 'Cambria'] }, actual);
    expect(result).toMatchObject({
      gate: 'pass',
      pages: { expected: 3, actual: 3, matches: true },
      fontsSubstituted: [
        { requested: 'Calibri', replacement: 'Carlito', metricCompatible: true },
        { requested: 'Cambria', replacement: 'Caladea', metricCompatible: true },
      ],
    });
  });

  it('warns on a page-count change or a substitution that may move the layout', async () => {
    const actual = await inspectPdf(await pdfWithFonts(4, ['DejaVuSans']));
    const result = compare(
      { expectedPages: 3, requestedFonts: ['Georgia', 'DejaVu Sans'] },
      actual
    );
    expect(result.gate).toBe('warn');
    expect(result.pages.matches).toBe(false);
    expect(result.fontsSubstituted).toEqual([
      { requested: 'Georgia', replacement: null, metricCompatible: false },
    ]);
  });
});
