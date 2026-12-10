import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import sharp from 'sharp';
import { PDFDocument, PDFName, StandardFonts, degrees } from 'pdf-lib';
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { splitPdf, parseRanges } from '../src/processors/splitPdf.js';
import { rotatePdf } from '../src/processors/rotatePdf.js';
import { protectPdf } from '../src/processors/protectPdf.js';
import { unlockPdf } from '../src/processors/unlockPdf.js';
import { compressPdf } from '../src/processors/compressPdf.js';
import { pdfToJpg } from '../src/processors/pdfToJpg.js';
import { openPdf } from '../src/processors/pdfFile.js';
import { runQpdf } from '../src/engines/qpdf.js';
import { makePdf, pageWidths } from './helpers.mjs';

/** A PDF with one large photo-like image (noise compresses badly, like real photos). */
async function photoPdf({ width = 3000, height = 2000, quality = 95 } = {}) {
  const noise = await sharp({
    create: { width, height, channels: 3, noise: { type: 'gaussian', mean: 128, sigma: 40 } },
  })
    .blur(1.2)
    .jpeg({ quality })
    .toBuffer();
  const doc = await PDFDocument.create();
  const image = await doc.embedJpg(noise);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawImage(image, { x: 20, y: 300, width: 555, height: 370 });
  page.drawText('Caption stays as text', { x: 20, y: 250, font, size: 18 });
  return Buffer.from(await doc.save());
}

async function encryptWith(bytes, user, { restrictOnly = false } = {}) {
  const args = [
    '--encrypt',
    `--user-password=${restrictOnly ? '' : user}`,
    '--owner-password=owner-secret',
    '--bits=256',
    ...(restrictOnly ? ['--print=none'] : []),
    '--',
    '/i.pdf',
    '/o.pdf',
  ];
  const result = await runQpdf(args, { files: { '/i.pdf': bytes }, read: ['/o.pdf'] });
  return result.outputs['/o.pdf'];
}

const zipEntries = async (filePath) => {
  const zip = await JSZip.loadAsync(await fs.readFile(filePath));
  return Object.keys(zip.files).sort();
};

describe('PDF tools (Phase 12: T03–T08)', () => {
  let workDir;
  let tenPages;
  const write = async (name, buffer) => {
    const filePath = path.join(workDir, `${Math.random().toString(36).slice(2)}-${name}`);
    await fs.writeFile(filePath, buffer);
    return { path: filePath, name, mimeType: 'application/pdf' };
  };
  const read = (output) => fs.readFile(output.path);

  beforeAll(async () => {
    tenPages = await makePdf([100, 110, 120, 130, 140, 150, 160, 170, 180, 190]);
  });
  beforeEach(async () => {
    workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'pdf-tools-'));
  });
  afterEach(() => fs.rm(workDir, { recursive: true, force: true }));

  describe('Split PDF (T03)', () => {
    it('reads page ranges, including open ones', () => {
      expect(parseRanges('1-3, 5, 8-', 10)).toEqual([
        [1, 3],
        [5, 5],
        [8, 10],
      ]);
      expect(() => parseRanges('9-12', 10)).toThrow(/has 10 pages/);
      expect(() => parseRanges('0', 10)).toThrow(/has 10 pages/);
    });

    it('makes one PDF per range, delivered as a ZIP', async () => {
      const { outputs, engine } = await splitPdf({
        inputs: [await write('Report.pdf', tenPages)],
        options: { mode: 'ranges', ranges: '1-3,5,8-', merge: 'no' },
        workDir,
      });
      expect(engine).toBe('qpdf');
      expect(outputs).toHaveLength(1);
      expect(outputs[0]).toMatchObject({ name: 'Report-split.zip', mimeType: 'application/zip' });
      expect(await zipEntries(outputs[0].path)).toEqual([
        'Report-page-5.pdf',
        'Report-pages-1-3.pdf',
        'Report-pages-8-10.pdf',
      ]);
      const zip = await JSZip.loadAsync(await read(outputs[0]));
      const last = await zip.file('Report-pages-8-10.pdf').async('nodebuffer');
      expect(await pageWidths(last)).toEqual([170, 180, 190]);
    });

    it('can merge the chosen ranges into one PDF', async () => {
      const { outputs } = await splitPdf({
        inputs: [await write('Report.pdf', tenPages)],
        options: { mode: 'ranges', ranges: '2,4-5', merge: 'yes' },
        workDir,
      });
      expect(outputs[0]).toMatchObject({ name: 'Report-selected-pages.pdf', pageCount: 3 });
      expect(await pageWidths(await read(outputs[0]))).toEqual([110, 130, 140]);
    });

    it('can split every page into its own PDF', async () => {
      const { outputs } = await splitPdf({
        inputs: [await write('Three.pdf', await makePdf([100, 200, 300]))],
        options: { mode: 'every-page' },
        workDir,
      });
      expect(await zipEntries(outputs[0].path)).toEqual([
        'Three-page-1.pdf',
        'Three-page-2.pdf',
        'Three-page-3.pdf',
      ]);
    });

    it('refuses ranges outside the document', async () => {
      await expect(
        splitPdf({
          inputs: [await write('Report.pdf', tenPages)],
          options: { mode: 'ranges', ranges: '4-11', merge: 'no' },
          workDir,
        })
      ).rejects.toMatchObject({ code: 'PAGE_RANGE_INVALID' });
    });
  });

  describe('Rotate PDF (T06)', () => {
    it('turns each file by its own angle on top of the existing rotation', async () => {
      const already = await PDFDocument.create();
      already.addPage([300, 200]).setRotation(degrees(90));
      const { outputs } = await rotatePdf({
        inputs: [
          await write('a.pdf', await makePdf([100, 200])),
          await write('b.pdf', Buffer.from(await already.save())),
          await write('c.pdf', await makePdf([100])),
        ],
        options: { rotations: [90, 180, 0] },
        workDir,
        now: new Date('2027-01-02T03:04:00Z'),
      });
      expect(outputs[0].name).toBe('omniconvert-rotated-20270102-0304.zip');
      const zip = await JSZip.loadAsync(await read(outputs[0]));
      const angles = async (file) =>
        (await PDFDocument.load(await zip.file(file).async('nodebuffer')))
          .getPages()
          .map((page) => page.getRotation().angle);
      expect(await angles('a.pdf')).toEqual([90, 90]);
      expect(await angles('b.pdf')).toEqual([270]);
      expect(await angles('c.pdf')).toEqual([0]);
    });

    it('keeps the file name for a single file', async () => {
      const { outputs } = await rotatePdf({
        inputs: [await write('Scan.pdf', await makePdf([100]))],
        options: { rotations: [270] },
        workDir,
      });
      expect(outputs[0]).toMatchObject({ name: 'Scan.pdf', pageCount: 1 });
    });
  });

  describe('Protect PDF (T07)', () => {
    it('encrypts with AES-256 so the password is needed to open it', async () => {
      const { outputs } = await protectPdf({
        inputs: [await write('Contract.pdf', await makePdf([100, 200]))],
        options: { password: 'correct horse' },
        workDir,
      });
      const protectedPath = { path: outputs[0].path, name: 'Contract.pdf' };
      await expect(openPdf(protectedPath)).rejects.toMatchObject({ code: 'PDF_ENCRYPTED' });
      const opened = await openPdf(protectedPath, { password: 'correct horse' });
      expect(opened).toMatchObject({ pages: 2, encrypted: true });
      const shown = await runQpdf(['--password=correct horse', '--show-encryption', '/p.pdf'], {
        files: { '/p.pdf': await read(outputs[0]) },
      });
      expect(shown.messages.join('\n')).toMatch(/file encryption method: AESv3/);
    });

    it('refuses a PDF that is already protected, and a missing password', async () => {
      const locked = await encryptWith(await makePdf([100]), 'x');
      await expect(
        protectPdf({
          inputs: [
            await write(
              'locked.pdf',
              await encryptWith(await makePdf([100]), '', { restrictOnly: true })
            ),
          ],
          options: { password: 'abcd' },
          workDir,
        })
      ).rejects.toMatchObject({ code: 'PDF_ALREADY_PROTECTED' });
      await expect(
        protectPdf({
          inputs: [await write('locked.pdf', locked)],
          options: { password: 'abcd' },
          workDir,
        })
      ).rejects.toMatchObject({ code: 'PDF_ENCRYPTED' });
      await expect(
        protectPdf({ inputs: [await write('a.pdf', await makePdf([100]))], options: {}, workDir })
      ).rejects.toMatchObject({ code: 'PASSWORD_REQUIRED' });
    });
  });

  describe('Unlock PDF (T08)', () => {
    it('removes a password the user knows', async () => {
      const locked = await encryptWith(await makePdf([100, 200, 300]), 'open sesame');
      const { outputs } = await unlockPdf({
        inputs: [await write('Statement.pdf', locked)],
        options: { password: 'open sesame' },
        workDir,
      });
      expect(outputs[0]).toMatchObject({ name: 'Statement.pdf', pageCount: 3 });
      const unlocked = await openPdf({ path: outputs[0].path, name: 'Statement.pdf' });
      expect(unlocked.encrypted).toBe(false);
      expect(await pageWidths(await read(outputs[0]))).toEqual([100, 200, 300]);
    });

    it('removes restrictions without asking for a password, even if one was typed', async () => {
      const restricted = await encryptWith(await makePdf([100]), '', { restrictOnly: true });
      for (const options of [{}, { password: 'not needed' }]) {
        const { outputs } = await unlockPdf({
          inputs: [await write('Restricted.pdf', restricted)],
          options,
          workDir,
        });
        expect((await openPdf({ path: outputs[0].path, name: 'x' })).encrypted).toBe(false);
      }
    });

    it('tells a missing password from a wrong one, and an unprotected file', async () => {
      const locked = await encryptWith(await makePdf([100]), 'right');
      await expect(
        unlockPdf({ inputs: [await write('a.pdf', locked)], options: {}, workDir })
      ).rejects.toMatchObject({ code: 'PASSWORD_REQUIRED' });
      await expect(
        unlockPdf({
          inputs: [await write('a.pdf', locked)],
          options: { password: 'wrong' },
          workDir,
        })
      ).rejects.toMatchObject({ code: 'PASSWORD_INCORRECT' });
      await expect(
        unlockPdf({ inputs: [await write('a.pdf', await makePdf([100]))], options: {}, workDir })
      ).rejects.toMatchObject({ code: 'PDF_NOT_PROTECTED' });
    });
  });

  describe('Compress PDF (T04)', () => {
    it('shrinks photos, keeps text as text, and scales by level', async () => {
      const original = await photoPdf();
      const sizes = {};
      for (const level of ['less', 'recommended', 'extreme']) {
        const { outputs, engine } = await compressPdf({
          inputs: [await write('Brochure.pdf', original)],
          options: { level },
          workDir,
        });
        expect(engine).toBe('pdf-lib+sharp+qpdf');
        const out = await read(outputs[0]);
        sizes[level] = out.length;
        const doc = await PDFDocument.load(out);
        expect(doc.getPageCount()).toBe(1);
        // the caption is still real text: its font is still in the file
        const fonts = doc.context
          .enumerateIndirectObjects()
          .map(([, object]) => object?.get?.(PDFName.of('BaseFont'))?.asString?.())
          .filter(Boolean);
        expect(fonts).toContain('/Helvetica');
      }
      expect(sizes.less).toBeLessThan(original.length);
      expect(sizes.recommended).toBeLessThan(sizes.less);
      expect(sizes.extreme).toBeLessThan(sizes.recommended);
    }, 60000);

    it('never returns a larger file', async () => {
      const tiny = await makePdf([100]);
      const { outputs } = await compressPdf({
        inputs: [await write('Tiny.pdf', tiny)],
        options: { level: 'extreme' },
        workDir,
      });
      expect((await read(outputs[0])).length).toBeLessThanOrEqual(tiny.length);
    });

    it('refuses protected PDFs and damaged files', async () => {
      const locked = await encryptWith(await makePdf([100]), 'pw');
      await expect(
        compressPdf({ inputs: [await write('a.pdf', locked)], options: {}, workDir })
      ).rejects.toMatchObject({ code: 'PDF_ENCRYPTED' });
      await expect(
        compressPdf({
          inputs: [await write('bad.pdf', Buffer.from('%PDF-1.7 not really'))],
          options: {},
          workDir,
        })
      ).rejects.toMatchObject({ code: 'PDF_CORRUPT' });
    });
  });

  describe('PDF to JPG (T05)', () => {
    it('draws one JPG per page at the chosen resolution, in a ZIP', async () => {
      const doc = await PDFDocument.create();
      const font = await doc.embedFont(StandardFonts.Helvetica);
      doc.addPage([595.28, 841.89]).drawText('Page one', { x: 50, y: 700, font, size: 30 });
      doc.addPage([841.89, 595.28]).drawText('Page two', { x: 50, y: 400, font, size: 30 });
      const { outputs, engine } = await pdfToJpg({
        inputs: [await write('Slides.pdf', Buffer.from(await doc.save()))],
        options: { quality: 'normal' },
        workDir,
      });
      expect(engine).toBe('pdfjs');
      expect(outputs[0]).toMatchObject({ name: 'Slides-jpg.zip', mimeType: 'application/zip' });
      const zip = await JSZip.loadAsync(await read(outputs[0]));
      expect(Object.keys(zip.files).sort()).toEqual(['Slides-page-1.jpg', 'Slides-page-2.jpg']);
      const first = await sharp(await zip.file('Slides-page-1.jpg').async('nodebuffer')).metadata();
      expect([first.format, first.width, first.height, first.density]).toEqual([
        'jpeg',
        1241,
        1754,
        150,
      ]);
      const second = await sharp(
        await zip.file('Slides-page-2.jpg').async('nodebuffer')
      ).metadata();
      expect([second.width, second.height]).toEqual([1754, 1241]);
    }, 60000);

    it('gives a single JPG for a one-page PDF; high quality doubles the resolution', async () => {
      const { outputs } = await pdfToJpg({
        inputs: [await write('Card.pdf', await makePdf([288]))],
        options: { quality: 'high' },
        workDir,
      });
      expect(outputs[0]).toMatchObject({ name: 'Card.jpg', mimeType: 'image/jpeg' });
      const meta = await sharp(await read(outputs[0])).metadata();
      expect([meta.width, meta.height]).toEqual([1200, 1250]);
    }, 60000);

    it('explains protected and damaged PDFs', async () => {
      const locked = await encryptWith(await makePdf([100]), 'pw');
      await expect(
        pdfToJpg({ inputs: [await write('a.pdf', locked)], options: {}, workDir })
      ).rejects.toMatchObject({ code: 'PDF_ENCRYPTED' });
      await expect(
        pdfToJpg({
          inputs: [await write('bad.pdf', Buffer.from('%PDF-1.7 broken'))],
          options: {},
          workDir,
        })
      ).rejects.toMatchObject({ code: 'PDF_CORRUPT' });
    });
  });
});
