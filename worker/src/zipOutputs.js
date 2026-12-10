/**
 * worker/src/zipOutputs.js
 * Several result files arrive as one ZIP (SRS FR-CORE-26): Split, PDF → JPG, and batches.
 * Entries are stored without recompression (PDFs and JPGs are already compressed) and names
 * are made unique, so two "report.pdf" inputs become "report.pdf" and "report (2).pdf".
 */

const fs = require('fs');
const path = require('path');
const { pipeline } = require('stream/promises');
const JSZip = require('jszip');

function uniqueName(name, used) {
  const { name: base, ext } = path.parse(name);
  let candidate = name;
  for (let n = 2; used.has(candidate.toLowerCase()); n += 1) candidate = `${base} (${n})${ext}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

/**
 * @param {{ path: string, name: string }[]} files
 * @returns {Promise<{ path: string, name: string, mimeType: string, pageCount: null }>}
 */
async function zipOutputs(files, { workDir, name }) {
  const zip = new JSZip();
  const used = new Set();
  for (const file of files) {
    zip.file(uniqueName(file.name, used), fs.createReadStream(file.path), {
      compression: 'STORE',
    });
  }
  const zipPath = path.join(workDir, `outputs-${Date.now()}.zip`);
  await pipeline(
    zip.generateNodeStream({ type: 'nodebuffer', streamFiles: true }),
    fs.createWriteStream(zipPath)
  );
  return { path: zipPath, name, mimeType: 'application/zip', pageCount: null };
}

/** One output stays itself; several become a ZIP called `zipName`. */
async function oneOrZip(files, { workDir, zipName }) {
  if (files.length === 1) return [files[0]];
  return [await zipOutputs(files, { workDir, name: zipName })];
}

module.exports = { zipOutputs, oneOrZip, uniqueName };
