import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import sharp from 'sharp';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { PDFDocument, PDFRawStream, PDFName, PDFArray } from 'pdf-lib';
import {
  imageToPdf,
  placement,
  withUserRotation,
  PAGE_SIZES,
  MARGINS,
} from '../src/processors/imageToPdf.js';

const solid = (width, height, background = { r: 200, g: 40, b: 40 }) =>
  sharp({ create: { width, height, channels: 3, background } });

/** Where the four corners of a drawn image end up after pdf-lib turns it by `rotate` degrees. */
function shownBox({ x, y, width, height, rotate }) {
  const rad = (rotate * Math.PI) / 180;
  const corners = [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height],
  ].map(([u, v]) => [
    x + u * Math.cos(rad) - v * Math.sin(rad),
    y + u * Math.sin(rad) + v * Math.cos(rad),
  ]);
  const xs = corners.map(([cx]) => cx);
  const ys = corners.map(([, cy]) => cy);
  return {
    left: Math.min(...xs),
    bottom: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  };
}

async function embeddedImages(buffer) {
  const pdf = await PDFDocument.load(buffer);
  const images = [];
  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue;
    if (object.dict.get(PDFName.of('Subtype'))?.toString() !== '/Image') continue;
    images.push({
      filter: object.dict.get(PDFName.of('Filter'))?.toString(),
      bytes: object.contents,
    });
  }
  return { pdf, images };
}

describe('Image to PDF (FR-T02-01…06)', () => {
  let workDir;
  const write = async (name, buffer) => {
    const filePath = path.join(workDir, name);
    await fs.writeFile(filePath, buffer);
    return { path: filePath, name };
  };
  const run = (inputs, options = {}) =>
    imageToPdf({ inputs, options, workDir, now: new Date(Date.UTC(2026, 11, 10, 9, 5)) });

  beforeEach(async () => {
    workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'image-test-'));
  });
  afterEach(() => fs.rm(workDir, { recursive: true, force: true }));

  describe('placement', () => {
    const box = { x: 20, y: 30, width: 500, height: 700 };
    it.each([0, 90, -90, 180])('shows a 400×300 image fitted and centred at %i°', (angle) => {
      const at = placement({ pixelWidth: 400, pixelHeight: 300, angle, box });
      const shown = shownBox(at);
      const quarter = Math.abs(angle) === 90;
      const expected = quarter
        ? { width: 500, height: 500 * (400 / 300) }
        : { width: 500, height: 375 };
      if (expected.height > 700) Object.assign(expected, { width: 700 * (300 / 400), height: 700 });
      expect(shown.width).toBeCloseTo(expected.width, 3);
      expect(shown.height).toBeCloseTo(expected.height, 3);
      expect(shown.left).toBeCloseTo(box.x + (box.width - expected.width) / 2, 3);
      expect(shown.bottom).toBeCloseTo(box.y + (box.height - expected.height) / 2, 3);
    });
  });

  it('embeds a plain JPEG byte for byte on an A4 portrait page', async () => {
    const jpeg = await solid(1200, 800).jpeg({ quality: 80 }).toBuffer();
    const { engine, outputs } = await run([await write('Holiday photo.jpeg', jpeg)]);
    expect(engine).toBe('sharp+pdf-lib');
    expect(outputs[0]).toMatchObject({ name: 'Holiday photo.pdf', pageCount: 1 });

    const { pdf, images } = await embeddedImages(await fs.readFile(outputs[0].path));
    const { width, height } = pdf.getPage(0).getSize();
    expect([width, height]).toEqual(PAGE_SIZES.a4);
    expect(images).toHaveLength(1);
    expect(images[0].filter).toBe('/DCTDecode');
    expect(Buffer.from(images[0].bytes).equals(jpeg)).toBe(true); // not re-compressed
  });

  it('adds the user’s clockwise rotation to the drawing angle (FR-T02-04)', () => {
    expect(withUserRotation(0, 0)).toBe(0);
    expect(withUserRotation(0, 90)).toBe(-90);
    expect(withUserRotation(0, 180)).toBe(180);
    expect(withUserRotation(0, 270)).toBe(90);
    expect(withUserRotation(-90, 90)).toBe(180); // EXIF 6 photo turned once more
    expect(withUserRotation(90, 90)).toBe(0); // EXIF 8 photo turned back upright
  });

  it('rotates each image as asked without re-compressing it (FR-T02-04)', async () => {
    const landscape = await solid(1600, 1200).jpeg().toBuffer();
    const { outputs } = await run(
      [await write('a.jpg', landscape), await write('b.jpg', landscape)],
      { pageSize: 'fit', rotations: [90, 0] }
    );
    const buffer = await fs.readFile(outputs[0].path);
    const { pdf, images } = await embeddedImages(buffer);
    // 72 dpi → 1 pt per pixel; the turned image makes a portrait page, the other landscape
    expect(pdf.getPage(0).getSize()).toEqual({ width: 1200, height: 1600 });
    expect(pdf.getPage(1).getSize()).toEqual({ width: 1600, height: 1200 });
    expect(images.every((image) => Buffer.from(image.bytes).equals(landscape))).toBe(true);
  });

  it('keeps rotated phone photos untouched and turns them on the page (FR-T02-02)', async () => {
    const jpeg = await solid(1600, 1200).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const { outputs } = await run([await write('phone.jpg', jpeg)]);
    const buffer = await fs.readFile(outputs[0].path);
    const { images } = await embeddedImages(buffer);
    expect(Buffer.from(images[0].bytes).equals(jpeg)).toBe(true);
    // The page draws it with a quarter turn (rotation matrix 0 -1 1 0).
    const pdf = await PDFDocument.load(buffer);
    const contents = pdf.getPage(0).node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray() : [contents];
    const text = streams
      .map((ref) => pdf.context.lookup(ref))
      .map((stream) => {
        const raw = Buffer.from(stream.contents);
        const flate = stream.dict.get(PDFName.of('Filter'))?.toString() === '/FlateDecode';
        return (flate ? zlib.inflateSync(raw) : raw).toString('latin1');
      })
      .join('\n');
    // a quarter turn clockwise: matrix (cos -90°, sin -90°, -sin, cos) = (≈0, -1, 1, ≈0)
    const turn = text.match(/(\S+) -1 1 (\S+) 0 0 cm/);
    expect(turn).not.toBeNull();
    expect(Math.abs(Number(turn[1]))).toBeLessThan(1e-9);
    // fitted to the full A4 width once turned upright
    expect(text).toMatch(/793\.70\d* 0 0 595\.28 0 0 cm/);
  });

  it('decodes mirrored, CMYK and transparent images, keeping transparency lossless', async () => {
    const mirrored = await solid(300, 200).jpeg().withMetadata({ orientation: 2 }).toBuffer();
    const cmyk = await solid(300, 200).toColourspace('cmyk').jpeg().toBuffer();
    const transparent = await sharp({
      create: { width: 50, height: 50, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0.5 } },
    })
      .png()
      .toBuffer();
    const webp = await solid(300, 200).webp().toBuffer();
    const { outputs } = await run([
      await write('mirrored.jpg', mirrored),
      await write('print.jpg', cmyk),
      await write('logo.png', transparent),
      await write('web.webp', webp),
    ]);
    expect(outputs[0]).toMatchObject({
      name: 'omniconvert-images-20261210-0905.pdf',
      pageCount: 4,
    });
    const { images } = await embeddedImages(await fs.readFile(outputs[0].path));
    const filters = images.map((image) => image.filter);
    expect(filters.filter((f) => f === '/DCTDecode')).toHaveLength(3); // mirrored, CMYK, WEBP
    expect(filters.filter((f) => f === '/FlateDecode').length).toBeGreaterThanOrEqual(1); // PNG
    expect(images.some((image) => Buffer.from(image.bytes).equals(cmyk))).toBe(false);
  });

  it('applies page size, orientation and margin options', async () => {
    const input = await write('a.png', await solid(400, 400).png().toBuffer());
    const sizes = async (options) => {
      const { outputs } = await run([input], options);
      const pdf = await PDFDocument.load(await fs.readFile(outputs[0].path));
      const { width, height } = pdf.getPage(0).getSize();
      return [Math.round(width), Math.round(height)];
    };
    expect(await sizes({ pageSize: 'letter', orientation: 'portrait' })).toEqual([612, 792]);
    expect(await sizes({ pageSize: 'a4', orientation: 'landscape' })).toEqual([842, 595]);
    // "Fit to image": 400 px at 96 DPI = 300 pt, plus a 20 mm margin on each side.
    expect(await sizes({ pageSize: 'fit', margin: 'large' })).toEqual([
      Math.round(300 + 2 * MARGINS.large),
      Math.round(300 + 2 * MARGINS.large),
    ]);
  });

  it('turns 8 mixed-orientation photos into an 8-page A4 PDF (acceptance)', async () => {
    const inputs = [];
    for (let i = 0; i < 8; i += 1) {
      const portrait = i % 2 === 0;
      const image = solid(portrait ? 900 : 1200, portrait ? 1200 : 900).jpeg();
      const tagged = i % 3 === 0 ? image.withMetadata({ orientation: [1, 6, 8, 3][i % 4] }) : image;
      inputs.push(await write(`photo-${i}.jpg`, await tagged.toBuffer()));
    }
    const { outputs } = await run(inputs, { pageSize: 'a4', orientation: 'portrait' });
    const pdf = await PDFDocument.load(await fs.readFile(outputs[0].path));
    expect(pdf.getPageCount()).toBe(8);
    for (const page of pdf.getPages()) {
      expect([page.getWidth(), page.getHeight()]).toEqual(PAGE_SIZES.a4);
    }
  });

  it('names an unreadable image with IMAGE_UNREADABLE (FR-T02-05)', async () => {
    const inputs = [
      await write('fine.png', await solid(10, 10).png().toBuffer()),
      await write('broken.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3])),
    ];
    await expect(run(inputs)).rejects.toMatchObject({
      code: 'IMAGE_UNREADABLE',
      message: '"broken.jpg" could not be read as an image.',
    });
  });
});
