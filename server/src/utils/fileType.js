/**
 * server/src/utils/fileType.js
 * Identifies a file by its bytes, not its name or claimed MIME type (SRS NFR-SEC-07,
 * FR-CORE-05). Reads only the start and the end of the file; archives are never extracted.
 */

const fs = require('fs/promises');

const HEAD_BYTES = 4096;
const TAIL_BYTES = 128 * 1024; // a ZIP's central directory (its file list) sits at the end

const startsWith = (buffer, bytes, offset = 0) =>
  buffer.length >= offset + bytes.length && bytes.every((byte, i) => buffer[offset + i] === byte);

const ascii = (text) => [...Buffer.from(text, 'latin1')];

async function readHeadAndTail(filePath) {
  const handle = await fs.open(filePath, 'r');
  try {
    const { size } = await handle.stat();
    const head = Buffer.alloc(Math.min(HEAD_BYTES, size));
    await handle.read(head, 0, head.length, 0);
    const tailLength = Math.min(TAIL_BYTES, size);
    const tail = Buffer.alloc(tailLength);
    await handle.read(tail, 0, tailLength, size - tailLength);
    return { head, tail };
  } finally {
    await handle.close();
  }
}

/** Returns a FILE_TYPES key ('pdf', 'png', 'docx', …) or null when unrecognised. */
function detectFromBytes(head, tail) {
  // PDF: "%PDF-" must appear within the first 1 KB (readers tolerate leading junk).
  if (head.subarray(0, 1024).includes('%PDF-')) return 'pdf';
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'jpg';
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(head, ascii('RIFF')) && startsWith(head, ascii('WEBP'), 8)) return 'webp';
  if (startsWith(head, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'doc';
  if (startsWith(head, ascii('{\\rtf'))) return 'rtf';
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04])) {
    // OpenDocument stores an uncompressed "mimetype" entry first.
    if (head.includes('mimetypeapplication/vnd.oasis.opendocument.text')) return 'odt';
    if (tail.includes('word/document.xml')) return 'docx';
  }
  return null;
}

async function detectFileType(filePath) {
  const { head, tail } = await readHeadAndTail(filePath);
  return detectFromBytes(head, tail);
}

module.exports = { detectFileType, detectFromBytes };
