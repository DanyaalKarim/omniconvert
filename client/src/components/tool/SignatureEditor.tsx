'use client';
/**
 * Sign PDF (T30): make a signature, then place it on the pages.
 *
 * 1. Create — draw it (mouse, pen or finger), type it (rendered in a handwriting font), or
 *    upload a picture of it. Typing is the keyboard-only way (WCAG 2.1.1, 2.5.7).
 * 2. Place — click a page to put the signature there, or use "Add to this page". A placed
 *    signature can be dragged; with the keyboard, arrows move it, Shift + arrows resize it and
 *    Delete removes it.
 *
 * The value sent is { image: PNG data URL, placements: [{ page, x, y, w, h }] } with positions
 * as fractions of the page as shown. The picture never leaves the browser except with the task,
 * and the server never stores it.
 */
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { ChevronLeft, ChevronRight, Copy, Eraser, PenLine, Trash2, Upload } from 'lucide-react';
import { openPdf, renderPdfPage, type PdfDocument } from '@/lib/pdfPreview';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/Button';
import { SegmentedControl } from '@/components/ui/SegmentedControl';

export type Placement = { page: number; x: number; y: number; w: number; h: number };
export type SignatureValue = { image: string; placements: Placement[] };

const PAGE_WIDTH = 560;
const PAD = { width: 600, height: 200 };
const MAX_DATA_URL = 140_000;
const STEP = 0.01;
const INKS = { black: '#111827', blue: '#1d4ed8' } as const;
const HANDWRITING = [
  {
    key: 'flowing',
    label: 'Flowing',
    css: '"Segoe Script", "Brush Script MT", "Snell Roundhand", cursive',
  },
  {
    key: 'neat',
    label: 'Neat',
    css: '"Lucida Handwriting", "Bradley Hand", "Segoe Print", cursive',
  },
  { key: 'classic', label: 'Classic', css: 'Georgia, "Times New Roman", serif' },
] as const;

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const round = (value: number) => Math.round(value * 10000) / 10000;

/** The inked part of a canvas, with a little room around it, as a PNG data URL (or null). */
function trimmedPng(canvas: HTMLCanvasElement): string | null {
  const context = canvas.getContext('2d');
  if (!context) return null;
  const { width, height } = canvas;
  const pixels = context.getImageData(0, 0, width, height).data;
  let top = height;
  let left = width;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] > 16) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
  }
  if (right < 0) return null;
  const margin = 8;
  left = Math.max(0, left - margin);
  top = Math.max(0, top - margin);
  right = Math.min(width - 1, right + margin);
  bottom = Math.min(height - 1, bottom + margin);
  // Downscale until the picture is small enough to send.
  for (let scale = 1; scale >= 0.25; scale /= 1.5) {
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round((right - left + 1) * scale));
    out.height = Math.max(1, Math.round((bottom - top + 1) * scale));
    out
      .getContext('2d')
      ?.drawImage(
        canvas,
        left,
        top,
        right - left + 1,
        bottom - top + 1,
        0,
        0,
        out.width,
        out.height
      );
    const url = out.toDataURL('image/png');
    if (url.length <= MAX_DATA_URL) return url;
  }
  return null;
}

function aspectOf(url: string): Promise<number> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image.naturalWidth / Math.max(1, image.naturalHeight));
    image.onerror = () => resolve(3);
    image.src = url;
  });
}

export function SignatureEditor({
  file,
  pageCount,
  value,
  onChange,
}: {
  file: File;
  pageCount: number | null;
  value: unknown;
  onChange: (value: SignatureValue | undefined) => void;
}) {
  const initial = (value as SignatureValue | undefined) ?? null;
  const [image, setImage] = useState<string | null>(initial?.image ?? null);
  const [ratio, setRatio] = useState(3);
  const [placements, setPlacements] = useState<Placement[]>(initial?.placements ?? []);
  const [method, setMethod] = useState<'draw' | 'type' | 'upload'>('draw');
  const [ink, setInk] = useState<keyof typeof INKS>('black');
  const [typed, setTyped] = useState('');
  const [hand, setHand] = useState<(typeof HANDWRITING)[number]['key']>('flowing');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [hasInk, setHasInk] = useState(false);
  const pad = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<{ x: number; y: number } | null>(null);

  const [doc, setDoc] = useState<PdfDocument | null>(null);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState<{ url: string; widthPt: number; heightPt: number } | null>(
    null
  );
  const [selected, setSelected] = useState<number | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const dragging = useRef<{ index: number; dx: number; dy: number } | null>(null);
  const total = doc?.numPages ?? pageCount ?? 1;

  // Report the value only when it is complete: a picture and at least one placement.
  function publish(nextImage: string | null, nextPlacements: Placement[]) {
    onChange(
      nextImage && nextPlacements.length > 0
        ? { image: nextImage, placements: nextPlacements }
        : undefined
    );
  }
  function updatePlacements(next: Placement[]) {
    setPlacements(next);
    publish(image, next);
  }
  async function applyImage(url: string | null) {
    setImage(url);
    if (url) setRatio(await aspectOf(url));
    publish(url, placements);
  }

  useEffect(() => {
    if (initial?.image) void aspectOf(initial.image).then(setRatio);
    // Only on first render: later changes come from this editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let closed = false;
    let close = () => {};
    openPdf(file)
      .then((opened) => {
        if (closed) return opened.close();
        close = opened.close;
        setDoc(opened.doc);
      })
      .catch(() => setFailed(true));
    return () => {
      closed = true;
      close();
    };
  }, [file]);

  useEffect(() => {
    if (!doc) return;
    let current: string | null = null;
    let cancelled = false;
    void renderPdfPage(doc, page, PAGE_WIDTH).then((result) => {
      if (cancelled || !result) {
        if (result) URL.revokeObjectURL(result.url);
        if (!result && !cancelled) setFailed(true);
        return;
      }
      current = result.url;
      setPreview(result);
    });
    return () => {
      cancelled = true;
      if (current) URL.revokeObjectURL(current);
    };
  }, [doc, page]);

  // ---- Create ------------------------------------------------------------------------------

  function padPoint(event: ReactPointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * PAD.width * 2,
      y: ((event.clientY - rect.top) / rect.height) * PAD.height * 2,
    };
  }
  function startStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = padPoint(event);
  }
  function continueStroke(event: ReactPointerEvent<HTMLCanvasElement>) {
    const context = pad.current?.getContext('2d');
    if (!drawing.current || !context) return;
    const next = padPoint(event);
    context.strokeStyle = INKS[ink];
    context.lineWidth = 5;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.beginPath();
    context.moveTo(drawing.current.x, drawing.current.y);
    context.lineTo(next.x, next.y);
    context.stroke();
    drawing.current = next;
    if (!hasInk) setHasInk(true);
  }
  function endStroke() {
    drawing.current = null;
  }
  function clearPad() {
    const canvas = pad.current;
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    setHasInk(false);
  }
  function takePad() {
    if (pad.current) void applyImage(trimmedPng(pad.current));
  }

  function takeTyped() {
    const text = typed.trim();
    if (!text) return;
    const font = HANDWRITING.find((h) => h.key === hand)?.css ?? 'cursive';
    const canvas = document.createElement('canvas');
    canvas.width = 1400;
    canvas.height = 320;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.font = `${hand === 'classic' ? 'italic ' : ''}120px ${font}`;
    context.fillStyle = INKS[ink];
    context.textBaseline = 'middle';
    context.fillText(text, 20, 160, 1360);
    void applyImage(trimmedPng(canvas));
  }

  async function takeUpload(picked: File | undefined) {
    setUploadError(null);
    if (!picked) return;
    if (!['image/png', 'image/jpeg'].includes(picked.type)) {
      setUploadError('Use a PNG or JPG picture.');
      return;
    }
    const url = URL.createObjectURL(picked);
    try {
      const bitmap = await new Promise<HTMLImageElement>((resolve, reject) => {
        const element = new Image();
        element.onload = () => resolve(element);
        element.onerror = reject;
        element.src = url;
      });
      const scale = Math.min(1, 1200 / bitmap.naturalWidth, 400 / bitmap.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(bitmap.naturalHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) return;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      // A white or light background becomes transparent, so only the ink is placed.
      const data = context.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < data.data.length; i += 4) {
        const light = (data.data[i] + data.data[i + 1] + data.data[i + 2]) / 3;
        if (light > 215) data.data[i + 3] = 0;
      }
      context.putImageData(data, 0, 0);
      const png = trimmedPng(canvas);
      if (!png) setUploadError('No signature could be found in that picture.');
      else void applyImage(png);
    } catch {
      setUploadError('That picture could not be opened.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // ---- Place --------------------------------------------------------------------------------

  /** A signature box `w` wide (fraction of the page), as tall as the picture needs. */
  function sized(w: number): { w: number; h: number } {
    const widthPt = preview?.widthPt ?? 595;
    const heightPt = preview?.heightPt ?? 842;
    const h = (w * widthPt) / ratio / heightPt;
    return { w: round(w), h: round(Math.min(h, 0.5)) };
  }
  function within(p: Placement): Placement {
    return {
      ...p,
      x: round(clamp(p.x, 0, 1 - p.w)),
      y: round(clamp(p.y, 0, 1 - p.h)),
    };
  }
  function placeAt(cx: number, cy: number, onPage = page) {
    const size = sized(0.3);
    const next = [
      ...placements,
      within({ page: onPage, x: cx - size.w / 2, y: cy - size.h / 2, ...size }),
    ];
    updatePlacements(next);
    setSelected(next.length - 1);
  }
  function placeOnEveryPage() {
    const size = sized(0.3);
    const existing = new Set(placements.map((p) => p.page));
    const added = Array.from({ length: total }, (_, i) => i + 1)
      .filter((n) => !existing.has(n))
      .map((n) => within({ page: n, x: 0.62, y: 0.86, ...size }));
    updatePlacements([...placements, ...added]);
  }
  function removeAt(index: number) {
    updatePlacements(placements.filter((_, i) => i !== index));
    setSelected(null);
  }

  function pagePoint(event: ReactPointerEvent) {
    const rect = surface.current!.getBoundingClientRect();
    return {
      x: clamp((event.clientX - rect.left) / rect.width),
      y: clamp((event.clientY - rect.top) / rect.height),
    };
  }
  function onSurfaceDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!image || event.target !== event.currentTarget) return;
    const point = pagePoint(event);
    placeAt(point.x, point.y);
  }
  function onBoxDown(event: ReactPointerEvent<HTMLButtonElement>, index: number) {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = pagePoint(event);
    dragging.current = {
      index,
      dx: point.x - placements[index].x,
      dy: point.y - placements[index].y,
    };
    setSelected(index);
  }
  function onBoxMove(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!dragging.current) return;
    const point = pagePoint(event);
    const { index, dx, dy } = dragging.current;
    const next = placements.map((p, i) =>
      i === index ? within({ ...p, x: point.x - dx, y: point.y - dy }) : p
    );
    setPlacements(next);
  }
  function onBoxUp() {
    if (dragging.current) publish(image, placements);
    dragging.current = null;
  }
  function onBoxKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const p = placements[index];
    const move: Record<string, [number, number]> = {
      ArrowLeft: [-STEP, 0],
      ArrowRight: [STEP, 0],
      ArrowUp: [0, -STEP],
      ArrowDown: [0, STEP],
    };
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      removeAt(index);
      return;
    }
    const delta = move[event.key];
    if (!delta) return;
    event.preventDefault();
    let next: Placement;
    if (event.shiftKey) {
      const grow = delta[0] !== 0 ? delta[0] : -delta[1];
      const size = sized(clamp(p.w + grow, 0.05, 0.9));
      next = within({ ...p, ...size });
    } else {
      next = within({ ...p, x: p.x + delta[0], y: p.y + delta[1] });
    }
    updatePlacements(placements.map((item, i) => (i === index ? next : item)));
  }

  const placedList = (
    <div>
      <h3 className="type-label text-ink">Placed signatures</h3>
      {placements.length === 0 ? (
        <p className="mt-2 text-sm text-ink-muted">None yet.</p>
      ) : (
        <ul className="mt-2 grid gap-2">
          {placements.map((placement, index) => (
            <li
              key={index}
              className="flex items-center justify-between gap-2 rounded-md bg-sunken px-3 py-2 text-sm"
            >
              <button
                type="button"
                className="text-left text-ink underline-offset-2 hover:underline"
                onClick={() => {
                  setPage(placement.page);
                  setSelected(index);
                }}
              >
                Signature {index + 1} · page {placement.page}
              </button>
              <button
                type="button"
                aria-label={`Remove signature ${index + 1} on page ${placement.page}`}
                className="grid size-8 place-items-center rounded-sm text-ink-subtle hover:bg-surface hover:text-danger-fg"
                onClick={() => removeAt(index)}
              >
                <Trash2 aria-hidden="true" className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const onThisPage = placements
    .map((placement, index) => ({ placement, index }))
    .filter(({ placement }) => placement.page === page);

  return (
    <section
      aria-labelledby="signature-heading"
      className="rounded-2xl border border-line bg-surface p-5 shadow-e1 sm:p-6"
    >
      <h2 id="signature-heading" className="type-h4 text-ink">
        1. Create your signature
      </h2>
      <div className="mt-4 flex flex-wrap items-end gap-4">
        <SegmentedControl
          label="How"
          value={method}
          onChange={(next) => setMethod(next as typeof method)}
          options={[
            { value: 'draw', label: 'Draw' },
            { value: 'type', label: 'Type' },
            { value: 'upload', label: 'Upload' },
          ]}
        />
        {method !== 'upload' && (
          <SegmentedControl
            label="Ink"
            value={ink}
            onChange={(next) => setInk(next as keyof typeof INKS)}
            options={[
              { value: 'black', label: 'Black' },
              { value: 'blue', label: 'Blue' },
            ]}
          />
        )}
      </div>

      {method === 'draw' && (
        <div className="mt-4">
          <canvas
            ref={pad}
            width={PAD.width * 2}
            height={PAD.height * 2}
            aria-label="Signature pad: draw your signature with a mouse, pen or finger. To use the keyboard, choose Type instead."
            role="img"
            className="block w-full max-w-[600px] touch-none rounded-md border border-dashed border-line-strong bg-white"
            style={{ aspectRatio: `${PAD.width} / ${PAD.height}` }}
            onPointerDown={startStroke}
            onPointerMove={continueStroke}
            onPointerUp={endStroke}
            onPointerCancel={endStroke}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              icon={<PenLine aria-hidden="true" />}
              disabled={!hasInk}
              onClick={takePad}
            >
              Use this signature
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon={<Eraser aria-hidden="true" />}
              onClick={clearPad}
            >
              Clear
            </Button>
          </div>
        </div>
      )}

      {method === 'type' && (
        <div className="mt-4 grid gap-3 sm:max-w-[600px]">
          <label htmlFor="typed-signature" className="type-label text-ink">
            Your name
          </label>
          <input
            id="typed-signature"
            value={typed}
            maxLength={60}
            onChange={(event) => setTyped(event.target.value)}
            className="h-12 w-full rounded-sm border border-line-strong bg-surface px-4 text-base text-ink focus:border-action focus:ring-4 focus:ring-primary-200 focus:outline-none dark:bg-sunken"
          />
          <SegmentedControl
            label="Style"
            value={hand}
            onChange={(next) => setHand(next as typeof hand)}
            options={HANDWRITING.map((h) => ({ value: h.key, label: h.label }))}
          />
          <p
            aria-hidden="true"
            className="min-h-16 truncate rounded-md bg-white px-4 py-2 text-4xl"
            style={{
              fontFamily: HANDWRITING.find((h) => h.key === hand)?.css,
              fontStyle: hand === 'classic' ? 'italic' : undefined,
              color: INKS[ink],
            }}
          >
            {typed || ' '}
          </p>
          <div>
            <Button
              size="sm"
              icon={<PenLine aria-hidden="true" />}
              disabled={!typed.trim()}
              onClick={takeTyped}
            >
              Use this signature
            </Button>
          </div>
        </div>
      )}

      {method === 'upload' && (
        <div className="mt-4">
          <label
            htmlFor="signature-upload"
            className="inline-flex cursor-pointer items-center gap-2 rounded-sm border border-line-strong px-4 py-2.5 text-sm font-medium text-ink hover:bg-sunken focus-within:ring-4 focus-within:ring-primary-200"
          >
            <Upload aria-hidden="true" className="size-4" />
            Choose a picture of your signature
            <input
              id="signature-upload"
              type="file"
              accept="image/png,image/jpeg"
              className="sr-only"
              onChange={(event) => void takeUpload(event.target.files?.[0])}
            />
          </label>
          <p className="mt-2 type-caption text-ink-subtle">
            PNG or JPG, on a plain light background (it is made see-through).
          </p>
          {uploadError && (
            <p role="alert" className="mt-2 text-sm text-danger-fg">
              {uploadError}
            </p>
          )}
        </div>
      )}

      {image && (
        <div className="mt-4 flex items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL */}
          <img
            src={image}
            alt="Your signature"
            className="h-14 max-w-[220px] rounded-sm bg-white object-contain p-1 ring-1 ring-line"
          />
          <p className="text-sm text-ink-muted" role="status">
            Signature ready.
          </p>
        </div>
      )}

      <h2 className="mt-8 type-h4 text-ink">2. Place it</h2>
      <p className="mt-1 text-sm text-ink-muted">
        {image
          ? 'Click the page where the signature goes, then drag it into place. Arrow keys move a selected signature; Shift + arrows resize it.'
          : 'Create your signature first.'}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          icon={<PenLine aria-hidden="true" />}
          disabled={!image}
          onClick={() => placeAt(0.77, 0.88)}
        >
          Add to this page
        </Button>
        {total > 1 && (
          <Button
            variant="ghost"
            size="sm"
            icon={<Copy aria-hidden="true" />}
            disabled={!image}
            onClick={placeOnEveryPage}
          >
            Add to every page
          </Button>
        )}
      </div>

      {failed ? (
        <div className="mt-4 grid gap-4">
          <p className="rounded-lg bg-sunken p-4 text-sm text-ink-muted" role="status">
            This PDF can’t be shown here, but it can still be signed: use “Add to this page”.
          </p>
          {placedList}
        </div>
      ) : (
        <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_240px]">
          <div>
            <div className="mx-auto w-full" style={{ maxWidth: PAGE_WIDTH }}>
              <div
                ref={surface}
                aria-label={`Page ${page} of ${total}`}
                className={cn(
                  'relative w-full touch-none select-none overflow-hidden rounded-md bg-white shadow-e2 ring-1 ring-line',
                  image ? 'cursor-copy' : 'cursor-not-allowed'
                )}
                style={{
                  aspectRatio: preview ? `${preview.widthPt} / ${preview.heightPt}` : '1 / 1.414',
                }}
                onPointerDown={onSurfaceDown}
              >
                {preview && (
                  // eslint-disable-next-line @next/next/no-img-element -- a local object URL
                  <img
                    src={preview.url}
                    alt=""
                    className="pointer-events-none absolute inset-0 size-full"
                    draggable={false}
                  />
                )}
                {image &&
                  onThisPage.map(({ placement, index }) => (
                    <button
                      key={index}
                      type="button"
                      aria-label={`Signature ${index + 1} on page ${page}. Arrow keys move it, Shift and arrows resize it; Delete removes it.`}
                      aria-pressed={selected === index}
                      onPointerDown={(event) => onBoxDown(event, index)}
                      onPointerMove={onBoxMove}
                      onPointerUp={onBoxUp}
                      onPointerCancel={onBoxUp}
                      onKeyDown={(event) => onBoxKey(event, index)}
                      onFocus={() => setSelected(index)}
                      className={cn(
                        'absolute cursor-move rounded-[2px] outline-none ring-1 ring-action/40 focus-visible:ring-2 focus-visible:ring-focus',
                        selected === index && 'ring-2 ring-action'
                      )}
                      style={{
                        left: `${placement.x * 100}%`,
                        top: `${placement.y * 100}%`,
                        width: `${placement.w * 100}%`,
                        height: `${placement.h * 100}%`,
                      }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- a local data URL */}
                      <img
                        src={image}
                        alt=""
                        className="pointer-events-none size-full object-contain"
                        draggable={false}
                      />
                    </button>
                  ))}
              </div>
            </div>
            {total > 1 && (
              <nav aria-label="Pages" className="mt-4 flex items-center justify-center gap-3">
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<ChevronLeft aria-hidden="true" />}
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  Previous
                </Button>
                <span className="text-sm text-ink-muted tabular" aria-live="polite">
                  Page {page} of {total}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  iconRight={<ChevronRight aria-hidden="true" />}
                  disabled={page >= total}
                  onClick={() => setPage(page + 1)}
                >
                  Next
                </Button>
              </nav>
            )}
          </div>
          {placedList}
        </div>
      )}
    </section>
  );
}
