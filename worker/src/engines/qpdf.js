/**
 * worker/src/engines/qpdf.js
 * qpdf 12 (Apache-2.0), compiled to WebAssembly, for Split, Rotate, Protect, Unlock and the
 * lossless part of Compress (SRS Appendix D). It runs inside the worker process: no system
 * package, and the same engine on Windows development machines and Linux servers.
 *
 * Each run gets a fresh engine instance with its own in-memory file system, so tasks never see
 * each other's files. qpdf's messages are captured (never printed) and returned with its exit
 * code: 0 success, 2 error, 3 success with warnings.
 */

const WASM_PATH = require.resolve('@neslinesli93/qpdf-wasm/dist/qpdf.wasm');

let factoryPromise;
const loadFactory = () => {
  factoryPromise ??= import('@neslinesli93/qpdf-wasm').then((module) => module.default);
  return factoryPromise;
};

/**
 * @param {string[]} args qpdf arguments, using the virtual paths given in `files`
 * @param {object} io
 * @param {Record<string, Uint8Array>} [io.files] virtual path → bytes, written before the run
 * @param {string[]} [io.read] virtual paths to read afterwards (a missing one is left out)
 * @param {string} [io.folder] a folder created before the run; every file qpdf writes there is
 *   returned too (e.g. the pages of --split-pages)
 * @returns {Promise<{ code: number, messages: string[], outputs: Record<string, Buffer> }>}
 */
async function runQpdf(args, { files = {}, read = [], folder } = {}) {
  const createModule = await loadFactory();
  const messages = [];

  // The engine binds console.log / console.error when it is created; point them at this run's
  // message list for that moment only, so qpdf's output never reaches the worker's logs.
  const { log, error } = console;
  let pending;
  try {
    // eslint-disable-next-line no-console -- swapped, not called: captures qpdf's output
    console.log = (...parts) => messages.push(parts.join(' '));
    console.error = (...parts) => messages.push(parts.join(' '));
    pending = createModule({
      locateFile: () => WASM_PATH,
      noInitialRun: true,
      thisProgram: 'qpdf',
    });
  } finally {
    // eslint-disable-next-line no-console -- restores the original
    console.log = log;
    console.error = error;
  }
  const qpdf = await pending;

  if (folder) qpdf.FS.mkdir(folder);
  for (const [name, bytes] of Object.entries(files)) qpdf.FS.writeFile(name, bytes);
  const exitCodeBefore = process.exitCode;
  let code;
  try {
    code = qpdf.callMain(args);
  } catch (err) {
    code = typeof err?.status === 'number' ? err.status : 2;
  } finally {
    process.exitCode = exitCodeBefore; // the engine sets the process exit code when it exits
  }

  const outputs = {};
  const wanted = [
    ...read,
    ...(folder
      ? qpdf.FS.readdir(folder)
          .filter((entry) => !entry.startsWith('.'))
          .map((entry) => `${folder}/${entry}`)
      : []),
  ];
  for (const name of wanted) {
    try {
      outputs[name] = Buffer.from(qpdf.FS.readFile(name));
    } catch {
      // not written
    }
  }
  return { code, messages, outputs };
}

/** qpdf exit codes: 0 and 3 (warnings only) both mean the output was written. */
const succeeded = (code) => code === 0 || code === 3;

module.exports = { runQpdf, succeeded };
