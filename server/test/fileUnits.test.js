import { describe, it, expect } from 'vitest';
import { detectFromBytes } from '../src/utils/fileType.js';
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
    ['doc', bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0), none],
    ['rtf', text('{\\rtf1\\ansi'), none],
    ['docx', bytes(0x50, 0x4b, 0x03, 0x04, 20, 0), text('...word/document.xml...')],
    [
      'odt',
      Buffer.concat([
        bytes(0x50, 0x4b, 0x03, 0x04),
        text('mimetypeapplication/vnd.oasis.opendocument.text'),
      ]),
      none,
    ],
  ])('recognises %s', (type, head, tail) => {
    expect(detectFromBytes(head, tail)).toBe(type);
  });

  it('rejects files that only pretend by name', () => {
    expect(detectFromBytes(text('hello, I am a text file'), none)).toBeNull();
    expect(detectFromBytes(bytes(0x4d, 0x5a, 0x90, 0), none)).toBeNull(); // Windows .exe
    expect(detectFromBytes(bytes(0x50, 0x4b, 0x03, 0x04), text('xl/workbook.xml'))).toBeNull();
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
