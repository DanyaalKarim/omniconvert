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

const CFB_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ENDOFCHAIN = 0xfffffffe;
const MAX_DIRECTORY_SECTORS = 64; // plenty for Office files; stops loops in crafted files

/**
 * Old Office files (.doc/.xls/.ppt) share one container, the Compound File Binary format.
 * Which application wrote it shows in the names of its streams, listed in the directory.
 * Reads only the header, the sector table and the directory sectors.
 * @returns {Promise<string[]>} stream names, or [] if the container cannot be read
 */
async function readCompoundFileNames(handle, size) {
  const header = Buffer.alloc(512);
  await handle.read(header, 0, 512, 0);
  const sectorShift = header.readUInt16LE(0x1e);
  if (sectorShift !== 9 && sectorShift !== 12) return [];
  const sectorSize = 1 << sectorShift;
  const sectorOffset = (sector) => (sector + 1) * sectorSize;
  const readSector = async (sector) => {
    const offset = sectorOffset(sector);
    if (offset + sectorSize > size) return null;
    const buffer = Buffer.alloc(sectorSize);
    await handle.read(buffer, 0, sectorSize, offset);
    return buffer;
  };

  // Where the sector table lives: 109 locations in the header, the rest in a chain of
  // extra sectors (files over about 7 MB).
  const fatSectors = [];
  const addLocations = (buffer, offset, count) => {
    for (let i = 0; i < count; i += 1) {
      const sector = buffer.readUInt32LE(offset + i * 4);
      if (sector < 0xfffffffa) fatSectors.push(sector);
    }
  };
  addLocations(header, 0x4c, 109);
  let extra = header.readUInt32LE(0x44);
  for (let count = 0; extra < 0xfffffffa && count < MAX_DIRECTORY_SECTORS; count += 1) {
    const block = await readSector(extra);
    if (!block) break;
    addLocations(block, 0, sectorSize / 4 - 1);
    extra = block.readUInt32LE(sectorSize - 4);
  }
  const entriesPerFatSector = sectorSize / 4;
  const nextSector = async (sector) => {
    const fatSector = fatSectors[Math.floor(sector / entriesPerFatSector)];
    if (fatSector === undefined) return ENDOFCHAIN;
    const table = await readSector(fatSector);
    return table ? table.readUInt32LE((sector % entriesPerFatSector) * 4) : ENDOFCHAIN;
  };

  const names = [];
  let sector = header.readUInt32LE(0x30);
  for (let count = 0; sector < 0xfffffffa && count < MAX_DIRECTORY_SECTORS; count += 1) {
    const directory = await readSector(sector);
    if (!directory) break;
    for (let offset = 0; offset + 128 <= directory.length; offset += 128) {
      const nameLength = directory.readUInt16LE(offset + 64);
      if (nameLength >= 2 && nameLength <= 64) {
        names.push(directory.toString('utf16le', offset, offset + nameLength - 2));
      }
    }
    sector = await nextSector(sector);
  }
  return names;
}

/** Which Office application a compound file belongs to, from its stream names. */
function compoundFileType(streamNames) {
  if (streamNames.includes('WordDocument')) return 'doc';
  if (streamNames.includes('Workbook') || streamNames.includes('Book')) return 'xls';
  if (streamNames.includes('PowerPoint Document')) return 'ppt';
  return null;
}

/**
 * Returns a FILE_TYPES key ('pdf', 'png', 'docx', …) or null when unrecognised.
 * For compound files, pass the stream names (see readCompoundFileNames).
 */
function detectFromBytes(head, tail, streamNames = []) {
  // PDF: "%PDF-" must appear within the first 1 KB (readers tolerate leading junk).
  if (head.subarray(0, 1024).includes('%PDF-')) return 'pdf';
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'jpg';
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(head, ascii('RIFF')) && startsWith(head, ascii('WEBP'), 8)) return 'webp';
  if (startsWith(head, CFB_SIGNATURE)) return compoundFileType(streamNames);
  if (startsWith(head, ascii('{\\rtf'))) return 'rtf';
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04])) {
    // OpenDocument stores an uncompressed "mimetype" entry first.
    const openDocument = {
      'mimetypeapplication/vnd.oasis.opendocument.text': 'odt',
      'mimetypeapplication/vnd.oasis.opendocument.spreadsheet': 'ods',
      'mimetypeapplication/vnd.oasis.opendocument.presentation': 'odp',
    };
    for (const [marker, type] of Object.entries(openDocument)) {
      // The exact type: "…text" must not match "…text-template" and the like.
      const at = head.indexOf(marker);
      if (at !== -1 && !/[a-z-]/.test(String.fromCharCode(head[at + marker.length] ?? 0))) {
        return type;
      }
    }
    // Office Open XML: the main part's name appears in the ZIP's file list at the end.
    if (tail.includes('word/document.xml')) return 'docx';
    if (tail.includes('xl/workbook.xml')) return 'xlsx';
    if (tail.includes('ppt/presentation.xml')) return 'pptx';
  }
  if (looksLikeHtml(head)) return 'html';
  return null;
}

/**
 * HTML (T15): text with no NUL bytes whose start, after a byte-order mark, spaces and comments,
 * is a doctype or an <html>, <head> or <body> tag. Binary files never pass.
 */
function looksLikeHtml(head) {
  const sample = head.subarray(0, 4096);
  if (sample.includes(0)) return false;
  const text = sample
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .replace(/^(\s|<!--[\s\S]*?-->)+/, '')
    .toLowerCase();
  return /^<(!doctype html|html[\s>]|head[\s>]|body[\s>])/.test(text);
}

async function detectFileType(filePath) {
  const { head, tail } = await readHeadAndTail(filePath);
  if (!startsWith(head, CFB_SIGNATURE)) return detectFromBytes(head, tail);
  const handle = await fs.open(filePath, 'r');
  try {
    const { size } = await handle.stat();
    return detectFromBytes(head, tail, await readCompoundFileNames(handle, size));
  } catch {
    return null;
  } finally {
    await handle.close();
  }
}

module.exports = { detectFileType, detectFromBytes };
