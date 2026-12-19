/**
 * The lines of text already on a PDF page, so Edit PDF can offer them for changing. Positions are
 * fractions of the page as shown. Text drawn sideways, and scans (pictures), are not offered.
 */
import type { PdfDocument } from './pdfPreview';

export type TextRun = {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  baseline: number;
  /** Points. */
  size: number;
  font: 'sans' | 'serif' | 'mono';
  bold: boolean;
};

/** One piece of text in points from the top left of the page, `y` at its baseline. */
export type TextPiece = {
  str: string;
  x: number;
  y: number;
  width: number;
  size: number;
  font: TextRun['font'];
  bold: boolean;
};

const round = (value: number) => Math.round(value * 10000) / 10000;
const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Joins pieces that sit on one line with no large gap (so table columns stay apart). */
export function joinPieces(pieces: TextPiece[], width: number, height: number): TextRun[] {
  const sorted = pieces
    .filter((piece) => piece.str.trim() && piece.size >= 2 && piece.size <= 200)
    .sort((a, b) => (Math.abs(a.y - b.y) < 1 ? a.x - b.x : a.y - b.y));
  const lines: TextPiece[] = [];
  for (const piece of sorted) {
    const last = lines.at(-1);
    const gap = last ? piece.x - (last.x + last.width) : 0;
    if (
      last &&
      Math.abs(last.y - piece.y) < 1 &&
      Math.abs(last.size - piece.size) < 0.5 &&
      last.bold === piece.bold &&
      last.font === piece.font &&
      gap > -piece.size * 0.5 &&
      gap < piece.size
    ) {
      const space = gap > piece.size * 0.12 && !/\s$/.test(last.str) && !/^\s/.test(piece.str);
      last.str += (space ? ' ' : '') + piece.str;
      last.width = piece.x + piece.width - last.x;
    } else {
      lines.push({ ...piece });
    }
  }
  return lines.map((line) => {
    const x = clamp(line.x / width);
    const y = clamp((line.y - line.size * 0.95) / height);
    return {
      text: line.str.trimEnd(),
      x: round(x),
      y: round(y),
      w: round(Math.max(0.002, Math.min(1 - x, line.width / width))),
      h: round(Math.max(0.002, Math.min(1 - y, (line.size * 1.22) / height))),
      baseline: round(clamp(line.y / height)),
      size: Math.round(line.size * 100) / 100,
      font: line.font,
      bold: line.bold,
    };
  });
}

/** Call after the page has been drawn: font names are known only then. */
export async function pageTextRuns(doc: PdfDocument, pageNumber: number): Promise<TextRun[]> {
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const [a, b, c, d, e, f] = viewport.transform;
  const pieces: TextPiece[] = [];
  for (const item of content.items) {
    if (!('str' in item) || !item.str) continue;
    const [ia, ib, ic, id, ie, iff] = item.transform as number[];
    // The direction the text runs, as shown: only level, left-to-right text can be changed.
    const runX = a * ia + c * ib;
    const runY = b * ia + d * ib;
    if (runX <= 0 || Math.abs(runY) > Math.abs(runX) * 0.02) continue;
    let name = '';
    let bold = false;
    try {
      const font = page.commonObjs.has(item.fontName) && page.commonObjs.get(item.fontName);
      if (font) {
        name = font.name ?? font.systemFontInfo?.baseFontName ?? font.cssFontInfo?.fontFamily ?? '';
        bold = Boolean(font.bold || font.black);
      }
    } catch {
      // The font's details only help to choose a similar one.
    }
    const look = `${content.styles[item.fontName]?.fontFamily ?? ''} ${name}`;
    pieces.push({
      str: item.str,
      x: a * ie + c * iff + e,
      y: b * ie + d * iff + f,
      width: item.width,
      size: Math.hypot(a * ic + c * id, b * ic + d * id),
      font: /mono|courier|consol/i.test(look)
        ? 'mono'
        : /(^|[^-\w])serif|times|georgia|garamond|cambria|roman/i.test(look)
          ? 'serif'
          : 'sans',
      bold: bold || /bold|black|heavy/i.test(name),
    });
  }
  return joinPieces(pieces, viewport.width, viewport.height);
}

const hex = (rgb: readonly number[]) =>
  `#${rgb.map((n) => n.toString(16).padStart(2, '0')).join('')}`;

/** The page's colour (most common) and the ink (furthest from it) in RGBA pixels. */
export function inkAndPaper(pixels: ArrayLike<number>): { color: string; background: string } {
  const counts = new Map<number, number>();
  for (let i = 0; i < pixels.length; i += 4) {
    const key = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let paper = 0xffffff;
  let most = 0;
  for (const [key, count] of counts) if (count > most) [paper, most] = [key, count];
  const rgb = (key: number) => [(key >> 16) & 255, (key >> 8) & 255, key & 255];
  const base = rgb(paper);
  let ink = 0x000000;
  let furthest = 0;
  for (const key of counts.keys()) {
    const distance = rgb(key).reduce((sum, n, i) => sum + Math.abs(n - base[i]), 0);
    if (distance > furthest) [ink, furthest] = [key, distance];
  }
  return { color: hex(rgb(ink)), background: hex(base) };
}

async function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

/** Reads the text and page colours from the drawn page; black on white if that fails. */
export async function runColours(url: string, run: TextRun) {
  try {
    const image = await loadImage(url);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(run.w * image.naturalWidth));
    canvas.height = Math.max(1, Math.round(run.h * image.naturalHeight));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no canvas');
    context.drawImage(
      image,
      -Math.round(run.x * image.naturalWidth),
      -Math.round(run.y * image.naturalHeight)
    );
    return inkAndPaper(context.getImageData(0, 0, canvas.width, canvas.height).data);
  } catch {
    return { color: '#000000', background: '#ffffff' };
  }
}

/** Largest picture sent, as a data URL (the API accepts 200 000 characters). */
const MAX_PICTURE = 190_000;

/** A picked picture made small enough to send, with its width ÷ height. */
export async function pictureToSend(file: File): Promise<{ image: string; ratio: number }> {
  if (!['image/png', 'image/jpeg'].includes(file.type))
    throw new Error('Use a PNG or JPG picture.');
  const url = URL.createObjectURL(file);
  try {
    const picture = await loadImage(url).catch(() => {
      throw new Error('That picture could not be opened.');
    });
    const { naturalWidth: width, naturalHeight: height } = picture;
    for (let side = 1400; side >= 150; side /= 1.35) {
      const scale = Math.min(1, side / Math.max(width, height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const context = canvas.getContext('2d');
      if (!context) break;
      context.drawImage(picture, 0, 0, canvas.width, canvas.height);
      let seeThrough = false;
      if (file.type === 'image/png') {
        const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
        for (let i = 3; i < data.length && !seeThrough; i += 4) seeThrough = data[i] < 250;
      }
      const image = seeThrough
        ? canvas.toDataURL('image/png')
        : canvas.toDataURL('image/jpeg', 0.85);
      if (image.length <= MAX_PICTURE) return { image, ratio: width / height };
    }
    throw new Error('That picture is too large.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
