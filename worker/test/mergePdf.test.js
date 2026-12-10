import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mergePdf } from '../src/processors/mergePdf.js';
import { makePdf, encrypt, pageWidths } from './helpers.mjs';

describe('Merge PDF processor (FR-T01-01…04)', () => {
  let workDir;
  const write = async (name, buffer) => {
    const filePath = path.join(workDir, name);
    await fs.writeFile(filePath, buffer);
    return { path: filePath, name };
  };

  beforeEach(async () => {
    workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'merge-test-'));
  });
  afterEach(() => fs.rm(workDir, { recursive: true, force: true }));

  it("keeps the user's file order and each file's page order", async () => {
    const inputs = [
      await write('b.pdf', await makePdf([201, 202])),
      await write('a.pdf', await makePdf([101])),
      await write('c.pdf', await makePdf([301, 302, 303])),
    ];
    const progress = [];
    const {
      engine,
      outputs: [output],
    } = await mergePdf({
      inputs,
      workDir,
      onProgress: (p) => progress.push(p),
      now: new Date(Date.UTC(2026, 11, 10, 9, 5)),
    });

    expect(engine).toBe('pdf-lib');
    expect(output).toMatchObject({
      name: 'omniconvert-merged-20261210-0905.pdf',
      mimeType: 'application/pdf',
      pageCount: 6,
    });
    expect(await pageWidths(await fs.readFile(output.path))).toEqual([
      201, 202, 101, 301, 302, 303,
    ]);
    expect(progress.at(-1)).toBe(80);
  });

  it('rejects password-protected inputs with PDF_ENCRYPTED', async () => {
    const inputs = [
      await write('ok.pdf', await makePdf([100])),
      await write('secret.pdf', encrypt(await makePdf([100]))),
    ];
    await expect(mergePdf({ inputs, workDir })).rejects.toMatchObject({
      code: 'PDF_ENCRYPTED',
      message: expect.stringContaining('"secret.pdf"'),
    });
  });

  it('names a damaged input with PDF_CORRUPT', async () => {
    const inputs = [
      await write('ok.pdf', await makePdf([100])),
      await write('broken.pdf', Buffer.from('%PDF-1.7\nnot really a pdf')),
    ];
    await expect(mergePdf({ inputs, workDir })).rejects.toMatchObject({
      code: 'PDF_CORRUPT',
      message: '"broken.pdf" appears to be damaged.',
    });
  });
});
