'use client';
/**
 * On-page editor for Edit PDF (T23), Redact PDF (T25) and Crop PDF (T17).
 * The page is drawn in the browser; boxes are drawn by dragging, text is placed by clicking.
 * Edit PDF also changes existing lines of text (covered and written again), adds pictures, and
 * draws with a pen. Placed items are dragged to move them; the corner of a box resizes it.
 * Positions are kept as fractions of the page as shown, so they don't depend on zoom.
 *
 * Keyboard (WCAG 2.1.1): each line of text is a button; "Add box" / "Add text" / image place an item in the middle of the page; a
 * focused box moves with the arrow keys and resizes with Shift + arrows; Delete removes it.
 * Every item is also listed beside the page with its own controls.
 */
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { ChevronLeft, ChevronRight, ImagePlus, Square, Trash2, Type } from 'lucide-react';
import { openPdf, renderPdfPage, type PdfDocument } from '@/lib/pdfPreview';
import { pageTextRuns, pictureToSend, runColours, type TextRun } from '@/lib/pdfText';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/Button';
import { SegmentedControl } from '@/components/ui/SegmentedControl';

export type Box = { x: number; y: number; w: number; h: number };
export type TextEdit = {
  type: 'text';
  page: number;
  x: number;
  y: number;
  text: string;
  size: number;
  color: string;
  font: 'sans' | 'serif' | 'mono';
  bold: boolean;
};
export type RectEdit = Box & {
  type: 'rect';
  page: number;
  fill: string | null;
  stroke: string | null;
  opacity: number;
};
/** An existing line of text, covered and written again. */
export type ReplaceEdit = Box &
  Omit<TextEdit, 'type'> & { type: 'replace'; baseline: number; background: string };
export type ImageEdit = Box & { type: 'image'; page: number; image: string };
export type DrawEdit = {
  type: 'draw';
  page: number;
  points: [number, number][];
  color: string;
  width: number;
};
export type Edit = TextEdit | RectEdit | ReplaceEdit | ImageEdit | DrawEdit;
export type Region = Box & { page: number };

type Mode = 'edit' | 'redact' | 'crop';
type EditTool = 'change' | 'text' | 'image' | 'pen' | 'box';

const TOOLS: { value: EditTool; label: string; help: string }[] = [
  { value: 'change', label: 'Change text', help: 'Click a line of text on the page to change it.' },
  {
    value: 'text',
    label: 'Add text',
    help: 'Click on the page to place text, then type it in the list.',
  },
  { value: 'image', label: 'Image', help: 'Choose a picture, then drag it where you want it.' },
  { value: 'pen', label: 'Pen', help: 'Draw on the page with your mouse, pen or finger.' },
  { value: 'box', label: 'Box', help: 'Drag on the page to draw a box.' },
];
/** All changes together, as JSON (the API accepts 600 000 characters). */
const MAX_EDITS = 590_000;
const MAX_POINTS = 2000;
const FONT_CSS = {
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, monospace',
  sans: 'Helvetica, Arial, sans-serif',
} as const;
const SIZES = [8, 10, 12, 14, 18, 24, 32, 48];

const PAGE_WIDTH = 560;
const STEP = 0.01;
const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const round = (value: number) => Math.round(value * 10000) / 10000;

/** Keeps a box inside the page and at least 1% each way. */
function fit(box: Box): Box {
  const w = clamp(box.w, 0.01, 1);
  const h = clamp(box.h, 0.01, 1);
  return {
    x: round(clamp(box.x, 0, 1 - w)),
    y: round(clamp(box.y, 0, 1 - h)),
    w: round(w),
    h: round(h),
  };
}

const BOX_STYLES = {
  whiteout: { label: 'White-out', fill: '#ffffff', stroke: null, opacity: 1 },
  highlight: { label: 'Highlight', fill: '#facc15', stroke: null, opacity: 0.35 },
  outline: { label: 'Outline', fill: null, stroke: '#dc2626', opacity: 1 },
} as const;
type BoxStyle = keyof typeof BOX_STYLES;

const styleOf = (edit: RectEdit): BoxStyle =>
  edit.stroke ? 'outline' : edit.opacity < 1 ? 'highlight' : 'whiteout';

export function PageEditor({
  mode,
  file,
  pageCount,
  value,
  onChange,
}: {
  mode: Mode;
  file: File;
  pageCount: number | null;
  /** edits (edit), regions (redact) or the crop area (crop) */
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const [doc, setDoc] = useState<PdfDocument | null>(null);
  const [failed, setFailed] = useState(false);
  const [page, setPage] = useState(1);
  const [image, setImage] = useState<{ url: string; widthPt: number; heightPt: number } | null>(
    null
  );
  const [tool, setTool] = useState<EditTool>(mode === 'edit' ? 'change' : 'box');
  const [boxStyle, setBoxStyle] = useState<BoxStyle>('whiteout');
  const [draft, setDraft] = useState<Box | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const [runs, setRuns] = useState<{ page: number; runs: TextRun[] } | null>(null);
  const [penColor, setPenColor] = useState('#1d4ed8');
  const [penWidth, setPenWidth] = useState(2);
  const [stroke, setStroke] = useState<[number, number][] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  /** A placed item being moved or resized, as it was when the drag began. */
  const moving = useRef<{
    index: number;
    from: { x: number; y: number };
    box: Box;
    edit?: Edit;
    resize: boolean;
  } | null>(null);
  const total = doc?.numPages ?? pageCount ?? 1;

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
      setImage(result);
      if (mode === 'edit') {
        pageTextRuns(doc, page)
          .then((found) => !cancelled && setRuns({ page, runs: found }))
          .catch(() => !cancelled && setRuns({ page, runs: [] }));
      }
    });
    return () => {
      cancelled = true;
      if (current) URL.revokeObjectURL(current);
    };
  }, [doc, page, mode]);

  // The items on this page, with their index in the full list.
  const edits = mode === 'edit' ? ((value as Edit[] | undefined) ?? []) : [];
  const regions = mode === 'redact' ? ((value as Region[] | undefined) ?? []) : [];
  const area = mode === 'crop' ? ((value as Box | undefined) ?? null) : null;
  const items: { index: number; box: Box; edit?: Edit }[] =
    mode === 'edit'
      ? edits.flatMap((edit, index) =>
          edit.page === page && edit.type !== 'draw'
            ? [
                {
                  index,
                  edit,
                  box:
                    edit.type !== 'text'
                      ? { x: edit.x, y: edit.y, w: edit.w, h: edit.h }
                      : {
                          x: edit.x,
                          y: edit.y,
                          w: 0.3,
                          h: (edit.size * 1.3) / (image?.heightPt ?? 842),
                        },
                },
              ]
            : []
        )
      : mode === 'redact'
        ? regions.flatMap((region, index) => (region.page === page ? [{ index, box: region }] : []))
        : area && page === 1
          ? [{ index: 0, box: area }]
          : [];

  const drawings =
    mode === 'edit'
      ? edits.filter((edit): edit is DrawEdit => edit.type === 'draw' && edit.page === page)
      : [];
  const pageRuns = runs?.page === page ? runs.runs : null;
  const changed = (run: TextRun) =>
    edits.some(
      (edit) =>
        edit.type === 'replace' && edit.page === page && edit.x === run.x && edit.y === run.y
    );

  /** Adds an edit unless everything together would be too large to send. */
  function append(edit: Edit): boolean {
    const next = [...edits, edit];
    if (JSON.stringify(next).length > MAX_EDITS) {
      setProblem('That is too much for one go. Save these changes first, then edit the new PDF.');
      return false;
    }
    setProblem(null);
    onChange(next);
    setSelected(edits.length);
    return true;
  }

  function focusText(index: number) {
    requestAnimationFrame(() => document.getElementById(`edit-text-${index}`)?.focus());
  }

  async function changeRun(run: TextRun) {
    const colours = image
      ? await runColours(image.url, run)
      : { color: '#000000', background: '#ffffff' };
    if (append({ type: 'replace', page, ...run, ...colours })) focusText(edits.length);
  }

  async function onPicture(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    event.target.value = '';
    if (!picked) return;
    try {
      const { image: picture, ratio } = await pictureToSend(picked);
      const shape = (image?.widthPt ?? 595) / (image?.heightPt ?? 842);
      let w = 0.4;
      let h = (w * shape) / ratio;
      if (h > 0.6) {
        w *= 0.6 / h;
        h = 0.6;
      }
      append({
        type: 'image',
        page,
        ...fit({ x: 0.5 - w / 2, y: 0.5 - h / 2, w, h }),
        image: picture,
      });
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'That picture could not be opened.');
    }
  }

  function addBox(box: Box) {
    const fitted = fit(box);
    if (mode === 'crop') return onChange(fitted);
    if (mode === 'redact') {
      onChange([...regions, { page, ...fitted }]);
      setSelected(regions.length);
      return;
    }
    const style = BOX_STYLES[boxStyle];
    onChange([
      ...edits,
      {
        type: 'rect',
        page,
        ...fitted,
        fill: style.fill,
        stroke: style.stroke,
        opacity: style.opacity,
      },
    ]);
    setSelected(edits.length);
  }

  function addText(x: number, y: number) {
    onChange([
      ...edits,
      {
        type: 'text',
        page,
        x: round(x),
        y: round(y),
        text: 'Your text',
        size: 14,
        color: '#111827',
        font: 'sans',
        bold: false,
      },
    ]);
    setSelected(edits.length);
    focusText(edits.length);
  }

  function replace(index: number, next: Edit | Region | Box) {
    if (mode === 'crop') return onChange(next);
    const list = mode === 'edit' ? edits : regions;
    onChange(list.map((item, i) => (i === index ? next : item)));
  }

  function remove(index: number) {
    if (mode === 'crop') return onChange(undefined);
    const list = mode === 'edit' ? edits : regions;
    onChange(list.filter((_, i) => i !== index));
    setSelected(null);
  }

  const point = (event: PointerEvent) => {
    const rect = (surface.current as HTMLDivElement).getBoundingClientRect();
    return {
      x: clamp((event.clientX - rect.left) / rect.width),
      y: clamp((event.clientY - rect.top) / rect.height),
    };
  };

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || (mode === 'crop' && page !== 1)) return;
    const start = point(event);
    if (mode === 'edit' && tool === 'text') return addText(start.x, start.y);
    if (mode === 'edit' && (tool === 'change' || tool === 'image')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (mode === 'edit' && tool === 'pen') {
      setStroke([[round(start.x), round(start.y)]]);
      return;
    }
    dragStart.current = start;
    setDraft({ ...start, w: 0, h: 0 });
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (stroke) {
      const { x, y } = point(event);
      const [lastX, lastY] = stroke[stroke.length - 1];
      if (Math.hypot(x - lastX, y - lastY) > 0.002 && stroke.length < MAX_POINTS) {
        setStroke([...stroke, [round(x), round(y)]]);
      }
      return;
    }
    if (!dragStart.current) return;
    const end = point(event);
    const start = dragStart.current;
    setDraft({
      x: Math.min(start.x, end.x),
      y: Math.min(start.y, end.y),
      w: Math.abs(end.x - start.x),
      h: Math.abs(end.y - start.y),
    });
  }
  function onPointerUp() {
    if (stroke) {
      if (stroke.length > 1) {
        append({ type: 'draw', page, points: stroke, color: penColor, width: penWidth });
      }
      setStroke(null);
      return;
    }
    if (draft && draft.w > 0.01 && draft.h > 0.01) addBox(draft);
    dragStart.current = null;
    setDraft(null);
  }

  function place(index: number, next: Box, edit?: Edit) {
    replace(
      index,
      edit ? ({ ...edit, ...next } as Edit) : mode === 'redact' ? { page, ...next } : next
    );
  }

  function onItemDown(
    event: PointerEvent<HTMLButtonElement>,
    index: number,
    box: Box,
    edit?: Edit
  ) {
    if (edit?.type === 'replace') return; // stays where the old text was
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const resize = (event.target as HTMLElement).dataset.resize !== undefined;
    moving.current = { index, from: point(event), box, edit, resize };
    setSelected(index);
  }
  function onItemMove(event: PointerEvent<HTMLButtonElement>) {
    const drag = moving.current;
    if (!drag) return;
    const to = point(event);
    const dx = to.x - drag.from.x;
    const dy = to.y - drag.from.y;
    if (Math.abs(dx) < 0.002 && Math.abs(dy) < 0.002) return;
    const { box, edit, index } = drag;
    if (edit?.type === 'text') {
      replace(index, { ...edit, x: round(clamp(edit.x + dx)), y: round(clamp(edit.y + dy)) });
    } else if (drag.resize) {
      const w = clamp(box.w + dx, 0.01, 1 - box.x);
      // Pictures keep their shape.
      const h = edit?.type === 'image' ? (w * box.h) / box.w : clamp(box.h + dy, 0.01, 1 - box.y);
      if (box.y + h <= 1) place(index, fit({ ...box, w, h }), edit);
    } else {
      place(index, fit({ ...box, x: box.x + dx, y: box.y + dy }), edit);
    }
  }
  function onItemUp() {
    moving.current = null;
  }

  function onBoxKey(event: KeyboardEvent, index: number, box: Box, edit?: Edit) {
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      return remove(index);
    }
    const delta = {
      ArrowLeft: [-STEP, 0],
      ArrowRight: [STEP, 0],
      ArrowUp: [0, -STEP],
      ArrowDown: [0, STEP],
    }[event.key];
    if (!delta || edit?.type === 'replace') return;
    event.preventDefault();
    const [dx, dy] = delta;
    if (edit?.type === 'text') {
      return replace(index, {
        ...edit,
        x: round(clamp(edit.x + dx)),
        y: round(clamp(edit.y + dy)),
      });
    }
    const moved = event.shiftKey
      ? fit({ ...box, w: box.w + dx, h: box.h + dy })
      : fit({ ...box, x: box.x + dx, y: box.y + dy });
    place(index, moved, edit);
  }

  if (failed) {
    return (
      <p className="rounded-lg bg-sunken p-4 text-sm text-ink-muted" role="status">
        This PDF can’t be shown here (it may be password-protected or damaged).
      </p>
    );
  }

  const scale = image ? PAGE_WIDTH / image.widthPt : 1;
  const heading = {
    edit: 'Edit the page',
    redact: 'Mark what to remove',
    crop: 'Draw the crop area',
  }[mode];
  const help = {
    edit:
      tool === 'change' && pageRuns?.length === 0
        ? 'No text was found on this page. It may be a scan: use Box (white-out) and Add text instead.'
        : (TOOLS.find((item) => item.value === tool)?.help ?? ''),
    redact:
      'Drag over anything that must be removed. Everything under a black box is deleted for good.',
    crop: 'Drag on the first page to choose what to keep.',
  }[mode];

  return (
    <section
      aria-labelledby="page-editor-heading"
      className="rounded-xl bg-surface p-5 shadow-e1 ring-1 ring-line dark:bg-raised"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="page-editor-heading" className="type-h4 text-ink">
            {heading}
          </h3>
          <p className="mt-1 text-sm text-ink-muted">{help}</p>
        </div>
        {mode === 'edit' && (
          <div className="w-full">
            <SegmentedControl
              label="Tool"
              value={tool}
              onChange={(next) => setTool(next as EditTool)}
              options={TOOLS}
            />
          </div>
        )}
      </div>
      {mode === 'edit' && tool === 'box' && (
        <div className="mt-4">
          <SegmentedControl
            label="Box style"
            value={boxStyle}
            onChange={(next) => setBoxStyle(next as BoxStyle)}
            options={Object.entries(BOX_STYLES).map(([key, style]) => ({
              value: key,
              label: style.label,
            }))}
          />
        </div>
      )}

      {mode === 'edit' && tool === 'pen' && (
        <div className="mt-4 flex flex-wrap items-center gap-4 text-sm text-ink-muted">
          <label className="flex items-center gap-2">
            Pen colour
            <input
              type="color"
              value={penColor}
              onChange={(event) => setPenColor(event.target.value)}
              className="h-7 w-9 cursor-pointer rounded-sm"
            />
          </label>
          <label className="flex items-center gap-2">
            Thickness
            <select
              value={penWidth}
              onChange={(event) => setPenWidth(Number(event.target.value))}
              className="rounded-sm bg-surface px-2 py-1 text-ink ring-1 ring-line dark:bg-sunken"
            >
              <option value={1}>Thin</option>
              <option value={2}>Medium</option>
              <option value={5}>Thick</option>
            </select>
          </label>
        </div>
      )}
      {problem && (
        <p role="alert" className="mt-4 text-sm text-danger-fg">
          {problem}
        </p>
      )}

      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_240px]">
        <div>
          <div className="mx-auto w-full" style={{ maxWidth: PAGE_WIDTH }}>
            <div
              ref={surface}
              role="application"
              aria-label={`Page ${page} of ${total}. ${help}`}
              className={cn(
                'relative w-full touch-none select-none overflow-hidden rounded-md bg-white shadow-e2 ring-1 ring-line',
                mode === 'edit' && tool === 'text'
                  ? 'cursor-text'
                  : mode === 'edit' && (tool === 'change' || tool === 'image')
                    ? 'cursor-default'
                    : 'cursor-crosshair'
              )}
              style={{ aspectRatio: image ? `${image.widthPt} / ${image.heightPt}` : '1 / 1.414' }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            >
              {image && (
                // eslint-disable-next-line @next/next/no-img-element -- a local object URL
                <img
                  src={image.url}
                  alt=""
                  className="pointer-events-none absolute inset-0 size-full"
                  draggable={false}
                />
              )}
              {mode === 'crop' && area && page === 1 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-black/45"
                  style={{
                    clipPath: `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${area.x * 100}% ${area.y * 100}%, ${area.x * 100}% ${(area.y + area.h) * 100}%, ${(area.x + area.w) * 100}% ${(area.y + area.h) * 100}%, ${(area.x + area.w) * 100}% ${area.y * 100}%, ${area.x * 100}% ${area.y * 100}%)`,
                  }}
                />
              )}
              {mode === 'edit' &&
                tool === 'change' &&
                pageRuns
                  ?.filter((run) => !changed(run))
                  .map((run) => (
                    <button
                      key={`${run.x}-${run.y}`}
                      type="button"
                      aria-label={`Change “${run.text}”`}
                      onClick={() => void changeRun(run)}
                      className="absolute cursor-text rounded-[2px] outline-none border border-dashed border-action hover:bg-action/15 focus-visible:ring-2 focus-visible:ring-focus"
                      style={{
                        left: `${run.x * 100}%`,
                        top: `${run.y * 100}%`,
                        width: `${run.w * 100}%`,
                        height: `${run.h * 100}%`,
                      }}
                    />
                  ))}
              {items.map(({ index, box, edit }) => {
                const isText = edit?.type === 'text' || edit?.type === 'replace';
                const fixed = edit?.type === 'replace';
                const label = isText
                  ? `Text “${edit.text}”`
                  : edit?.type === 'image'
                    ? 'Picture'
                    : mode === 'redact'
                      ? `Area to remove ${index + 1}`
                      : mode === 'crop'
                        ? 'Crop area'
                        : `Box ${index + 1}`;
                return (
                  <button
                    key={index}
                    type="button"
                    aria-label={
                      fixed
                        ? `${label}. Delete brings the old text back.`
                        : `${label}. Arrow keys move it${isText ? '' : ', Shift and arrows resize it'}; Delete removes it.`
                    }
                    aria-pressed={selected === index}
                    onClick={() => setSelected(index)}
                    onKeyDown={(event) => onBoxKey(event, index, box, edit)}
                    onPointerDown={(event) => onItemDown(event, index, box, edit)}
                    onPointerMove={onItemMove}
                    onPointerUp={onItemUp}
                    onPointerCancel={onItemUp}
                    className={cn(
                      'absolute rounded-[2px] outline-none focus-visible:ring-2 focus-visible:ring-focus',
                      !fixed && 'cursor-move',
                      // The pen draws over placed items instead of moving them.
                      mode === 'edit' && tool === 'pen' && 'pointer-events-none',
                      mode === 'redact' && 'bg-black',
                      mode === 'crop' && 'ring-2 ring-white ring-offset-1 ring-offset-black/40',
                      selected === index && 'ring-2 ring-action'
                    )}
                    style={{
                      left: `${box.x * 100}%`,
                      top: `${box.y * 100}%`,
                      width: edit?.type === 'text' ? 'auto' : `${box.w * 100}%`,
                      height: edit?.type === 'text' ? 'auto' : `${box.h * 100}%`,
                      ...(edit?.type === 'rect'
                        ? {
                            background: edit.fill ?? 'transparent',
                            opacity: edit.opacity,
                            border: edit.stroke ? `2px solid ${edit.stroke}` : undefined,
                          }
                        : {}),
                      ...(fixed ? { background: edit.background } : {}),
                    }}
                  >
                    {edit?.type === 'image' && (
                      // eslint-disable-next-line @next/next/no-img-element -- a data URL
                      <img
                        src={edit.image}
                        alt=""
                        className="pointer-events-none size-full"
                        draggable={false}
                      />
                    )}
                    {selected === index && !isText && (
                      <span
                        data-resize=""
                        aria-hidden="true"
                        className="absolute -bottom-1.5 -right-1.5 size-4 cursor-nwse-resize rounded-full border-2 border-white bg-action shadow-e1"
                      />
                    )}
                    {isText && (
                      <span
                        className={cn(
                          'block whitespace-pre text-left leading-[1.2]',
                          fixed && 'absolute left-0'
                        )}
                        style={{
                          ...(fixed
                            ? {
                                top:
                                  (edit.baseline - edit.y) * (image?.heightPt ?? 842) * scale -
                                  edit.size * scale * 0.95,
                              }
                            : {}),
                          fontSize: edit.size * scale,
                          color: edit.color,
                          fontWeight: edit.bold ? 700 : 400,
                          fontFamily: FONT_CSS[edit.font],
                        }}
                      >
                        {edit.text}
                      </span>
                    )}
                  </button>
                );
              })}
              {(drawings.length > 0 || stroke) && (
                <svg
                  aria-hidden="true"
                  viewBox={`0 0 ${image?.widthPt ?? 595} ${image?.heightPt ?? 842}`}
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-0 size-full"
                >
                  {[
                    ...drawings,
                    ...(stroke ? [{ points: stroke, color: penColor, width: penWidth }] : []),
                  ].map((line, i) => (
                    <polyline
                      key={i}
                      points={line.points
                        .map(
                          ([x, y]) =>
                            `${x * (image?.widthPt ?? 595)},${y * (image?.heightPt ?? 842)}`
                        )
                        .join(' ')}
                      fill="none"
                      stroke={line.color}
                      strokeWidth={line.width}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ))}
                </svg>
              )}
              {draft && (
                <div
                  aria-hidden="true"
                  className={cn(
                    'absolute border-2 border-dashed',
                    mode === 'redact' ? 'border-black bg-black/60' : 'border-action bg-action/10'
                  )}
                  style={{
                    left: `${draft.x * 100}%`,
                    top: `${draft.y * 100}%`,
                    width: `${draft.w * 100}%`,
                    height: `${draft.h * 100}%`,
                  }}
                />
              )}
            </div>
          </div>
          {total > 1 && mode !== 'crop' && (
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

        <div className="space-y-3">
          <input
            ref={picker}
            type="file"
            accept="image/png,image/jpeg"
            className="hidden"
            aria-label="Choose a picture"
            onChange={(event) => void onPicture(event)}
          />
          {!(mode === 'edit' && (tool === 'change' || tool === 'pen')) && (
            <Button
              variant="secondary"
              size="sm"
              className="w-full"
              icon={
                mode === 'edit' && tool === 'image' ? (
                  <ImagePlus aria-hidden="true" />
                ) : mode === 'edit' && tool === 'text' ? (
                  <Type aria-hidden="true" />
                ) : (
                  <Square aria-hidden="true" />
                )
              }
              onClick={() =>
                mode === 'edit' && tool === 'image'
                  ? picker.current?.click()
                  : mode === 'edit' && tool === 'text'
                    ? addText(0.3, 0.45)
                    : addBox({ x: 0.25, y: 0.4, w: 0.5, h: mode === 'crop' ? 0.4 : 0.08 })
              }
              disabled={mode === 'crop' && page !== 1}
            >
              {mode === 'crop'
                ? area
                  ? 'Reset crop area'
                  : 'Add crop area'
                : mode === 'edit' && tool === 'image'
                  ? 'Choose image'
                  : mode === 'edit' && tool === 'text'
                    ? 'Add text'
                    : 'Add box'}
            </Button>
          )}
          {mode === 'edit' &&
            edits.map((edit, index) =>
              edit.type === 'text' || edit.type === 'replace' ? (
                <div
                  key={index}
                  className={cn(
                    'rounded-lg p-3 ring-1 ring-line',
                    selected === index && 'ring-action'
                  )}
                >
                  <label htmlFor={`edit-text-${index}`} className="type-caption text-ink-subtle">
                    {edit.type === 'replace' ? 'Changed text' : 'Text'} on page {edit.page}
                  </label>
                  <textarea
                    id={`edit-text-${index}`}
                    rows={2}
                    maxLength={2000}
                    value={edit.text}
                    onFocus={() => {
                      setSelected(index);
                      if (edit.page !== page) setPage(edit.page);
                    }}
                    onChange={(event) => replace(index, { ...edit, text: event.target.value })}
                    className="mt-1 w-full resize-y rounded-md bg-surface px-2 py-1.5 text-sm text-ink ring-1 ring-line focus:outline-none focus:ring-2 focus:ring-focus dark:bg-sunken"
                  />
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1 text-xs text-ink-muted">
                      Size
                      <select
                        value={edit.size}
                        onChange={(event) =>
                          replace(index, { ...edit, size: Number(event.target.value) })
                        }
                        className="rounded-sm bg-surface px-1 py-0.5 text-xs text-ink ring-1 ring-line dark:bg-sunken"
                      >
                        {(SIZES.includes(edit.size)
                          ? SIZES
                          : [...SIZES, edit.size].sort((a, b) => a - b)
                        ).map((size) => (
                          <option key={size} value={size}>
                            {Math.round(size * 10) / 10}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex items-center gap-1 text-xs text-ink-muted">
                      Font
                      <select
                        value={edit.font}
                        onChange={(event) =>
                          replace(index, { ...edit, font: event.target.value as TextEdit['font'] })
                        }
                        className="rounded-sm bg-surface px-1 py-0.5 text-xs text-ink ring-1 ring-line dark:bg-sunken"
                      >
                        <option value="sans">Sans</option>
                        <option value="serif">Serif</option>
                        <option value="mono">Mono</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-1 text-xs text-ink-muted">
                      Colour
                      <input
                        type="color"
                        value={edit.color}
                        onChange={(event) => replace(index, { ...edit, color: event.target.value })}
                        className="h-6 w-8 cursor-pointer rounded-sm"
                      />
                    </label>
                    <label className="flex items-center gap-1 text-xs text-ink-muted">
                      <input
                        type="checkbox"
                        checked={edit.bold}
                        onChange={(event) =>
                          replace(index, { ...edit, bold: event.target.checked })
                        }
                      />
                      Bold
                    </label>
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<Trash2 aria-hidden="true" />}
                      onClick={() => remove(index)}
                      aria-label={`Remove text on page ${edit.page}`}
                    >
                      {edit.type === 'replace' ? 'Undo' : 'Remove'}
                    </Button>
                  </div>
                </div>
              ) : (
                <div
                  key={index}
                  className="flex items-center justify-between rounded-lg px-3 py-2 text-sm ring-1 ring-line"
                >
                  <span className="text-ink">
                    {edit.type === 'rect'
                      ? BOX_STYLES[styleOf(edit)].label
                      : edit.type === 'image'
                        ? 'Picture'
                        : 'Drawing'}{' '}
                    · page {edit.page}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<Trash2 aria-hidden="true" />}
                    onClick={() => remove(index)}
                    aria-label={`Remove ${
                      { rect: 'box', image: 'picture', draw: 'drawing' }[edit.type]
                    } on page ${edit.page}`}
                  >
                    Remove
                  </Button>
                </div>
              )
            )}
          {mode === 'redact' && regions.length > 0 && (
            <ul className="space-y-2" aria-label="Areas to remove">
              {regions.map((region, index) => (
                <li
                  key={index}
                  className="flex items-center justify-between rounded-lg px-3 py-2 text-sm ring-1 ring-line"
                >
                  <span className="text-ink">
                    Area {index + 1} · page {region.page}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<Trash2 aria-hidden="true" />}
                    onClick={() => remove(index)}
                    aria-label={`Remove area ${index + 1}`}
                  >
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {mode === 'crop' && area && (
            <p className="text-sm text-ink-muted tabular">
              Keeping {Math.round(area.w * 100)}% × {Math.round(area.h * 100)}% of the page.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
