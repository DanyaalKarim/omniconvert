'use client';
/**
 * On-page editor for Edit PDF (T23), Redact PDF (T25) and Crop PDF (T17).
 * The page is drawn in the browser; boxes are drawn by dragging, text is placed by clicking.
 * Positions are kept as fractions of the page as shown, so they don't depend on zoom.
 *
 * Keyboard (WCAG 2.1.1): "Add box" / "Add text" place an item in the middle of the page; a
 * focused box moves with the arrow keys and resizes with Shift + arrows; Delete removes it.
 * Every item is also listed beside the page with its own controls.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ChevronLeft, ChevronRight, Square, Trash2, Type } from 'lucide-react';
import { openPdf, renderPdfPage, type PdfDocument } from '@/lib/pdfPreview';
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
export type Edit = TextEdit | RectEdit;
export type Region = Box & { page: number };

type Mode = 'edit' | 'redact' | 'crop';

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
  const [tool, setTool] = useState<'box' | 'text'>(mode === 'edit' ? 'text' : 'box');
  const [boxStyle, setBoxStyle] = useState<BoxStyle>('whiteout');
  const [draft, setDraft] = useState<Box | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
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
    });
    return () => {
      cancelled = true;
      if (current) URL.revokeObjectURL(current);
    };
  }, [doc, page]);

  // The items on this page, with their index in the full list.
  const edits = mode === 'edit' ? ((value as Edit[] | undefined) ?? []) : [];
  const regions = mode === 'redact' ? ((value as Region[] | undefined) ?? []) : [];
  const area = mode === 'crop' ? ((value as Box | undefined) ?? null) : null;
  const items: { index: number; box: Box; edit?: Edit }[] =
    mode === 'edit'
      ? edits.flatMap((edit, index) =>
          edit.page === page
            ? [
                {
                  index,
                  edit,
                  box:
                    edit.type === 'rect'
                      ? edit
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
    requestAnimationFrame(() => document.getElementById(`edit-text-${edits.length}`)?.focus());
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
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStart.current = start;
    setDraft({ ...start, w: 0, h: 0 });
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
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
    if (draft && draft.w > 0.01 && draft.h > 0.01) addBox(draft);
    dragStart.current = null;
    setDraft(null);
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
    if (!delta) return;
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
    replace(index, edit ? { ...edit, ...moved } : mode === 'redact' ? { page, ...moved } : moved);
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
      tool === 'text'
        ? 'Click on the page to place text, then type it in the list.'
        : 'Drag on the page to draw a box.',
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
          <SegmentedControl
            label="Add"
            value={tool}
            onChange={(next) => setTool(next as 'box' | 'text')}
            options={[
              { value: 'text', label: 'Text' },
              { value: 'box', label: 'Box' },
            ]}
          />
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

      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_240px]">
        <div>
          <div className="mx-auto w-full" style={{ maxWidth: PAGE_WIDTH }}>
            <div
              ref={surface}
              role="application"
              aria-label={`Page ${page} of ${total}. ${help}`}
              className={cn(
                'relative w-full touch-none select-none overflow-hidden rounded-md bg-white shadow-e2 ring-1 ring-line',
                mode === 'edit' && tool === 'text' ? 'cursor-text' : 'cursor-crosshair'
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
              {items.map(({ index, box, edit }) => {
                const label =
                  edit?.type === 'text'
                    ? `Text “${edit.text}”`
                    : mode === 'redact'
                      ? `Area to remove ${index + 1}`
                      : mode === 'crop'
                        ? 'Crop area'
                        : `Box ${index + 1}`;
                return (
                  <button
                    key={index}
                    type="button"
                    aria-label={`${label}. Arrow keys move it${edit?.type === 'text' ? '' : ', Shift and arrows resize it'}; Delete removes it.`}
                    aria-pressed={selected === index}
                    onClick={() => setSelected(index)}
                    onKeyDown={(event) => onBoxKey(event, index, box, edit)}
                    className={cn(
                      'absolute rounded-[2px] outline-none focus-visible:ring-2 focus-visible:ring-focus',
                      mode === 'redact' && 'bg-black',
                      mode === 'crop' && 'ring-2 ring-white ring-offset-1 ring-offset-black/40',
                      selected === index && 'ring-2 ring-brand'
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
                    }}
                  >
                    {edit?.type === 'text' && (
                      <span
                        className="block whitespace-pre text-left leading-[1.2]"
                        style={{
                          fontSize: edit.size * scale,
                          color: edit.color,
                          fontWeight: edit.bold ? 700 : 400,
                          fontFamily:
                            edit.font === 'serif'
                              ? 'Georgia, serif'
                              : edit.font === 'mono'
                                ? 'ui-monospace, monospace'
                                : 'Helvetica, Arial, sans-serif',
                        }}
                      >
                        {edit.text}
                      </span>
                    )}
                  </button>
                );
              })}
              {draft && (
                <div
                  aria-hidden="true"
                  className={cn(
                    'absolute border-2 border-dashed',
                    mode === 'redact' ? 'border-black bg-black/60' : 'border-brand bg-brand/10'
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
          <Button
            variant="secondary"
            size="sm"
            className="w-full"
            icon={
              mode === 'edit' && tool === 'text' ? (
                <Type aria-hidden="true" />
              ) : (
                <Square aria-hidden="true" />
              )
            }
            onClick={() =>
              mode === 'edit' && tool === 'text'
                ? addText(0.3, 0.45)
                : addBox({ x: 0.25, y: 0.4, w: 0.5, h: mode === 'crop' ? 0.4 : 0.08 })
            }
            disabled={mode === 'crop' && page !== 1}
          >
            {mode === 'crop'
              ? area
                ? 'Reset crop area'
                : 'Add crop area'
              : mode === 'edit' && tool === 'text'
                ? 'Add text'
                : 'Add box'}
          </Button>
          {mode === 'edit' &&
            edits.map((edit, index) =>
              edit.type === 'text' ? (
                <div
                  key={index}
                  className={cn(
                    'rounded-lg p-3 ring-1 ring-line',
                    selected === index && 'ring-brand'
                  )}
                >
                  <label htmlFor={`edit-text-${index}`} className="type-caption text-ink-subtle">
                    Text on page {edit.page}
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
                        {[8, 10, 12, 14, 18, 24, 32, 48].map((size) => (
                          <option key={size} value={size}>
                            {size}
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
                      Remove
                    </Button>
                  </div>
                </div>
              ) : (
                <div
                  key={index}
                  className="flex items-center justify-between rounded-lg px-3 py-2 text-sm ring-1 ring-line"
                >
                  <span className="text-ink">
                    {BOX_STYLES[styleOf(edit)].label} · page {edit.page}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<Trash2 aria-hidden="true" />}
                    onClick={() => remove(index)}
                    aria-label={`Remove box on page ${edit.page}`}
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
