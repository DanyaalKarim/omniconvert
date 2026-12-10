import { describe, it, expect } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { detectFromBytes, detectFileType } from '../src/utils/fileType.js';
import { sanitizeFileName } from '../src/utils/fileName.js';
import { regionFromEndpoint } from '../src/services/storageService.js';

const bytes = (...values) => Buffer.from(values);
const text = (value) => Buffer.from(value, 'latin1');
const none = Buffer.alloc(0);

describe('file type detection by content (NFR-SEC-07)', () => {
  it.each([
    ['pdf', text('%PDF-1.7\n...'), none],
    ['pdf', Buffer.concat([text('junk-before-header '), text('%PDF-1.4')]), none],
    ['jpg', bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10), none],
    ['png', bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0), none],
    ['webp', Buffer.concat([text('RIFF'), bytes(1, 2, 3, 4), text('WEBPVP8 ')]), none],
    ['rtf', text('{\\rtf1\\ansi'), none],
    ['docx', bytes(0x50, 0x4b, 0x03, 0x04, 20, 0), text('...word/document.xml...')],
    ['xlsx', bytes(0x50, 0x4b, 0x03, 0x04, 20, 0), text('...xl/workbook.xml...')],
    ['pptx', bytes(0x50, 0x4b, 0x03, 0x04, 20, 0), text('...ppt/presentation.xml...')],
    ...['text', 'spreadsheet', 'presentation'].map((kind, i) => [
      ['odt', 'ods', 'odp'][i],
      Buffer.concat([
        bytes(0x50, 0x4b, 0x03, 0x04),
        text(`mimetypeapplication/vnd.oasis.opendocument.${kind}PK`),
      ]),
      none,
    ]),
  ])('recognises %s', (type, head, tail) => {
    expect(detectFromBytes(head, tail)).toBe(type);
  });

  it('rejects files that only pretend by name', () => {
    expect(detectFromBytes(text('hello, I am a text file'), none)).toBeNull();
    expect(detectFromBytes(bytes(0x4d, 0x5a, 0x90, 0), none)).toBeNull(); // Windows .exe
    expect(detectFromBytes(bytes(0x50, 0x4b, 0x03, 0x04), text('some/other.xml'))).toBeNull();
    // An OpenDocument template is not the document type itself.
    const template = Buffer.concat([
      bytes(0x50, 0x4b, 0x03, 0x04),
      text('mimetypeapplication/vnd.oasis.opendocument.text-template'),
    ]);
    expect(detectFromBytes(template, none)).toBeNull();
  });
});

/**
 * A minimal Compound File (the container of .doc/.xls/.ppt): header, one sector-table sector
 * and one directory sector listing the root and the given streams.
 */
function compoundFile(streamNames) {
  const sector = 512;
  const file = Buffer.alloc(sector * 3, 0);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(file, 0);
  file.writeUInt16LE(0x3e, 0x18);
  file.writeUInt16LE(3, 0x1a);
  file.writeUInt16LE(0xfffe, 0x1c);
  file.writeUInt16LE(9, 0x1e); // 512-byte sectors
  file.writeUInt16LE(6, 0x20);
  file.writeUInt32LE(1, 0x2c); // one sector-table sector
  file.writeUInt32LE(1, 0x30); // directory starts at sector 1
  file.writeUInt32LE(4096, 0x38);
  file.writeUInt32LE(0xfffffffe, 0x3c);
  file.writeUInt32LE(0xfffffffe, 0x44); // no extra sector-table chain
  file.fill(0xff, 0x4c, sector); // the other header locations: unused
  file.writeUInt32LE(0, 0x4c); // sector table in sector 0
  const table = sector; // sector 0
  file.fill(0xff, table, table + sector);
  file.writeUInt32LE(0xfffffffd, table); // sector 0: the table itself
  file.writeUInt32LE(0xfffffffe, table + 4); // sector 1: end of the directory chain
  const directory = sector * 2; // sector 1
  ['Root Entry', ...streamNames].forEach((name, i) => {
    const at = directory + i * 128;
    const encoded = Buffer.from(`${name}\0`, 'utf16le');
    encoded.copy(file, at);
    file.writeUInt16LE(encoded.length, at + 64);
    file[at + 66] = i === 0 ? 5 : 2; // root storage / stream
  });
  return file;
}

describe('old Office files are told apart by their streams', () => {
  it.each([
    ['doc', ['WordDocument', '1Table']],
    ['xls', ['Workbook']],
    ['ppt', ['PowerPoint Document', 'Current User']],
    [null, ['SomethingElse']],
  ])('recognises %s', async (type, streams) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-cfb-'));
    try {
      const filePath = path.join(dir, 'file.bin');
      await fs.writeFile(filePath, compoundFile(streams));
      expect(await detectFileType(filePath)).toBe(type);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('refuses a damaged container instead of guessing', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-cfb-'));
    try {
      const filePath = path.join(dir, 'file.bin');
      await fs.writeFile(filePath, compoundFile(['WordDocument']).subarray(0, 600));
      expect(await detectFileType(filePath)).toBeNull();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('file names (§7.2 files.original_name)', () => {
  it('drops paths, control characters and leading dots', () => {
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeFileName('C:\\Users\\me\\Report Final.docx')).toBe('Report Final.docx');
    expect(sanitizeFileName('..hidden.pdf')).toBe('hidden.pdf');
    expect(sanitizeFileName('bad\u0000<>name?.pdf')).toBe('badname.pdf');
    expect(sanitizeFileName('')).toBe('file');
  });

  it('keeps Unicode names and the extension when shortening to 255', () => {
    expect(sanitizeFileName('رپورٹ.pdf')).toBe('رپورٹ.pdf');
    const long = sanitizeFileName(`${'a'.repeat(400)}.pdf`);
    expect(long).toHaveLength(255);
    expect(long.endsWith('.pdf')).toBe(true);
  });
});

describe('storage region', () => {
  it('reads the region from Backblaze and AWS endpoints, otherwise auto', () => {
    expect(regionFromEndpoint('https://s3.us-east-005.backblazeb2.com')).toBe('us-east-005');
    expect(regionFromEndpoint('https://s3.eu-west-1.amazonaws.com')).toBe('eu-west-1');
    expect(regionFromEndpoint('https://abc.r2.cloudflarestorage.com')).toBe('auto');
  });
});
