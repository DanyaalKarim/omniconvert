/**
 * First-page thumbnails for PDFs in the workspace (SRS FR-CORE-11, NFR-PERF-06), drawn in the
 * browser with pdf.js from the file the user picked: nothing extra is sent to the server.
 * pdf.js is loaded only when the first PDF arrives, and at most two pages render at a time so a
 * large batch does not freeze the page. A file that cannot be drawn (damaged or
 * password-protected) simply keeps the generic page tile.
 */

const THUMB_WIDTH = 320; // CSS pixels × device scale, enough for a sharp 168 px tile on HiDPI
const MAX_PARALLEL = 2;

type PdfJs = typeof import('pdfjs-dist');
let pdfjs: Promise<PdfJs> | null = null;

export function loadPdfJs(): Promise<PdfJs> {
  pdfjs ??= import('pdfjs-dist').then((module) => {
    module.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString();
    return module;
  });
  return pdfjs;
}

let running = 0;
const waiting: (() => void)[] = [];

async function slot<T>(work: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve));
  running += 1;
  try {
    return await work();
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

/** Renders page 1 of `file` and returns an object URL for a PNG, or null if it cannot. */
export function pdfThumbnail(file: File): Promise<string | null> {
  return slot(async () => {
    let loadingTask: ReturnType<PdfJs['getDocument']> | null = null;
    try {
      const { getDocument } = await loadPdfJs();
      loadingTask = getDocument({
        data: new Uint8Array(await file.arrayBuffer()),
        enableXfa: false, // draw the plain page, never interactive XFA forms
      });
      const document = await loadingTask.promise;
      const page = await document.getPage(1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: THUMB_WIDTH / base.width });
      const canvas = window.document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport, background: '#ffffff' }).promise;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      return blob ? URL.createObjectURL(blob) : null;
    } catch {
      return null;
    } finally {
      void loadingTask?.destroy();
    }
  });
}

export type PdfDocument = Awaited<ReturnType<PdfJs['getDocument']>['promise']>;

/** Opens a picked PDF for the page editors; call `close` when done. */
export async function openPdf(file: File): Promise<{ doc: PdfDocument; close: () => void }> {
  const { getDocument } = await loadPdfJs();
  const loadingTask = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    enableXfa: false,
  });
  const doc = await loadingTask.promise;
  return { doc, close: () => void loadingTask.destroy() };
}

/**
 * Draws one page `width` CSS pixels wide (sharp on HiDPI) and returns an object URL for it,
 * with the page's size in points as shown (rotation applied).
 */
export function renderPdfPage(
  doc: PdfDocument,
  pageNumber: number,
  width: number
): Promise<{ url: string; widthPt: number; heightPt: number } | null> {
  return slot(async () => {
    try {
      const page = await doc.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const viewport = page.getViewport({ scale: (width * ratio) / base.width });
      const canvas = window.document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport, background: '#ffffff' }).promise;
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      return blob
        ? { url: URL.createObjectURL(blob), widthPt: base.width, heightPt: base.height }
        : null;
    } catch {
      return null;
    }
  });
}
