'use client';
/**
 * Workspace file tiles — OC-UXD-001 §5.5. Order matters (merge order), so tiles can be
 * reordered by mouse drag or fully by keyboard via the grip handle: Space picks up,
 * arrow keys move, Space drops, Esc cancels — each step announced (WCAG 2.5.7, 4.1.3).
 * PDFs show their real first page (FR-CORE-11); images can be turned a quarter at a time
 * (FR-T02-04), and the preview turns with them.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  CircleAlert,
  FileText,
  GripVertical,
  Plus,
  RotateCcw,
  RotateCcwSquare,
  RotateCwSquare,
  X,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { formatBytes, middleTruncate } from '@/lib/format';
import { ProgressRing } from '@/components/ui/Progress';

export interface WorkspaceFile {
  key: string;
  file: File;
  status: 'uploading' | 'ready' | 'error';
  progress: number;
  remoteId?: string;
  pageCount?: number | null;
  error?: string;
  previewUrl?: string;
  /** Clockwise turn chosen by the user, in degrees: 0, 90, 180 or 270. */
  rotation?: number;
}

/** File-type badge colours (dark text on a light tint, 4.5:1 or better). */
const SHEET = 'bg-[#e6f4ea] text-[#1d6b3f]';
const SLIDES = 'bg-[#fdeee8] text-[#b23a1c]';
const BADGE: Record<string, string> = {
  pdf: 'bg-[#fdecec] text-[#c0262d]',
  xlsx: SHEET,
  xls: SHEET,
  ods: SHEET,
  pptx: SLIDES,
  ppt: SLIDES,
  odp: SLIDES,
};

function Thumbnail({ item }: { item: WorkspaceFile }) {
  if (item.previewUrl) {
    const rotation = item.rotation ?? 0;
    // A quarter turn swaps width and height, so the image is laid out in a box the shape of
    // the tile turned on its side (tile is 3:4) and then rotated into place.
    const quarter = rotation % 180 !== 0;
    return (
      // eslint-disable-next-line @next/next/no-img-element -- local blob preview
      <img
        src={item.previewUrl}
        alt=""
        draggable={false}
        className="absolute top-1/2 left-1/2 object-contain transition-transform duration-300 ease-standard motion-reduce:transition-none"
        style={{
          width: quarter ? '133.334%' : '100%',
          height: quarter ? '75%' : '100%',
          transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
        }}
      />
    );
  }
  const extension = (item.file.name.split('.').pop() ?? '').toLowerCase();
  return (
    <div className="flex size-full flex-col bg-white p-3 text-left">
      <div className="h-1.5 w-3/5 rounded-full bg-neutral-300" />
      <div className="mt-2 space-y-1.5">
        {[90, 100, 75, 95, 60, 85, 70].map((width, i) => (
          <div key={i} className="h-1 rounded-full bg-neutral-200" style={{ width: `${width}%` }} />
        ))}
      </div>
      <span
        className={cn(
          'mt-auto inline-flex w-fit items-center gap-1 rounded-xs px-1.5 py-0.5 text-[10px] font-bold tracking-wide',
          BADGE[extension] ?? 'bg-[#e9f4fd] text-[#1d6fb8]'
        )}
      >
        <FileText size={10} aria-hidden="true" />
        {extension.toUpperCase()}
      </span>
    </div>
  );
}

export function FileGrid({
  items,
  ordered,
  canAddMore,
  onAdd,
  onRemove,
  onRetry,
  onMove,
  addLabel,
  rotatable = false,
  onRotate,
}: {
  items: WorkspaceFile[];
  ordered: boolean;
  canAddMore: boolean;
  onAdd: () => void;
  onRemove: (key: string) => void;
  onRetry: (key: string) => void;
  onMove: (from: number, to: number) => void;
  addLabel: string;
  /** Show rotate buttons on each tile (Image to PDF, Rotate PDF). */
  rotatable?: boolean;
  onRotate?: (key: string, rotation: number) => void;
}) {
  const [picked, setPicked] = useState<{ key: string; origin: number } | null>(null);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const handles = useRef(new Map<string, HTMLButtonElement>());

  // Keep focus on the moved tile's handle after React re-renders the new order.
  useEffect(() => {
    if (picked) handles.current.get(picked.key)?.focus();
  }, [items, picked]);

  function onHandleKey(event: KeyboardEvent, index: number, item: WorkspaceFile) {
    const total = items.length;
    const name = item.file.name;
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      if (picked) {
        setPicked(null);
        setAnnouncement(`${name} dropped at position ${index + 1} of ${total}.`);
      } else {
        setPicked({ key: item.key, origin: index });
        setAnnouncement(
          `Picked up ${name}, position ${index + 1} of ${total}. Use the arrow keys to move, Space to drop, Escape to cancel.`
        );
      }
      return;
    }
    if (event.key === 'Escape' && picked) {
      event.preventDefault();
      onMove(index, picked.origin);
      setPicked(null);
      setAnnouncement(`Move cancelled. ${name} is back at position ${picked.origin + 1}.`);
      return;
    }
    if (!picked) return;
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const target = index + step;
    if (target < 0 || target >= total) return;
    onMove(index, target);
    setAnnouncement(`${name}, position ${target + 1} of ${total}.`);
  }

  function rotate(item: WorkspaceFile, step: 90 | -90) {
    const rotation = ((((item.rotation ?? 0) + step) % 360) + 360) % 360;
    onRotate?.(item.key, rotation);
    setAnnouncement(
      rotation === 0
        ? `${item.file.name} is upright.`
        : `${item.file.name} turned ${rotation}° clockwise.`
    );
  }

  return (
    <>
      <p aria-live="assertive" className="sr-only">
        {announcement}
      </p>
      <ol
        aria-label="Selected files"
        className="grid grid-cols-2 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(168px,1fr))]"
      >
        {items.map((item, index) => {
          const isPicked = picked?.key === item.key;
          return (
            <li
              key={item.key}
              draggable={ordered && item.status !== 'error'}
              onDragStart={(event) => {
                setDragKey(item.key);
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', item.key);
              }}
              onDragOver={(event) => {
                if (!dragKey || dragKey === item.key) return;
                event.preventDefault();
                event.stopPropagation();
                const from = items.findIndex((other) => other.key === dragKey);
                if (from !== -1 && from !== index) onMove(from, index);
              }}
              onDrop={(event) => {
                if (dragKey) {
                  event.preventDefault();
                  event.stopPropagation();
                }
              }}
              onDragEnd={() => setDragKey(null)}
              className={cn(
                'group relative flex flex-col rounded-md bg-surface p-2 shadow-e1 ring-1 ring-line transition-[transform,box-shadow,opacity] duration-200 ease-standard animate-rise dark:bg-raised',
                item.status === 'error' && 'ring-2 ring-danger-fill',
                (isPicked || dragKey === item.key) &&
                  'z-10 scale-[1.03] shadow-e4 ring-2 ring-action',
                dragKey === item.key && 'opacity-70'
              )}
            >
              <div className="relative aspect-[3/4] overflow-hidden rounded-sm bg-sunken ring-1 ring-line">
                <Thumbnail item={item} />
                {item.status === 'uploading' && (
                  <div className="absolute inset-0 grid place-items-center bg-surface/70 backdrop-blur-[2px] dark:bg-raised/70">
                    <ProgressRing value={item.progress} size={40} />
                    <span className="sr-only">Uploading, {Math.round(item.progress * 100)}%</span>
                  </div>
                )}
                {rotatable && item.status !== 'error' && (
                  <div className="absolute inset-x-0 bottom-2 flex justify-center gap-1.5 opacity-100 transition-opacity duration-150 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => rotate(item, -90)}
                      aria-label={`Rotate ${item.file.name} left`}
                      title="Rotate left"
                      className="grid size-8 place-items-center rounded-full bg-surface/95 text-ink-muted shadow-e2 ring-1 ring-line transition-colors hover:text-link dark:bg-raised/95"
                    >
                      <RotateCcwSquare aria-hidden="true" size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => rotate(item, 90)}
                      aria-label={`Rotate ${item.file.name} right`}
                      title="Rotate right"
                      className="grid size-8 place-items-center rounded-full bg-surface/95 text-ink-muted shadow-e2 ring-1 ring-line transition-colors hover:text-link dark:bg-raised/95"
                    >
                      <RotateCwSquare aria-hidden="true" size={16} />
                    </button>
                  </div>
                )}
                {ordered && (
                  <span
                    aria-hidden="true"
                    className="absolute top-2 left-2 grid size-6 place-items-center rounded-full bg-neutral-900/80 text-xs font-bold text-white tabular"
                  >
                    {index + 1}
                  </span>
                )}
              </div>
              <div className="flex items-start gap-1 px-1 pt-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink" title={item.file.name}>
                    {middleTruncate(item.file.name, 24)}
                  </p>
                  <p className="type-caption text-ink-subtle tabular">
                    {item.status === 'error' ? (
                      <span className="inline-flex items-center gap-1 text-danger-fg">
                        <CircleAlert aria-hidden="true" size={12} /> Not added
                      </span>
                    ) : (
                      <>
                        {item.pageCount
                          ? `${item.pageCount} ${item.pageCount === 1 ? 'page' : 'pages'} · `
                          : ''}
                        {formatBytes(item.file.size)}
                      </>
                    )}
                  </p>
                </div>
              </div>
              {item.status === 'error' && (
                <div className="px-1 pt-1">
                  <p className="text-xs leading-4 text-danger-fg">{item.error}</p>
                  <button
                    type="button"
                    onClick={() => onRetry(item.key)}
                    className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-link hover:underline"
                  >
                    <RotateCcw aria-hidden="true" size={12} /> Retry
                  </button>
                </div>
              )}
              <div className="absolute top-3 right-3 flex flex-col gap-1">
                <button
                  type="button"
                  onClick={() => onRemove(item.key)}
                  aria-label={`Remove ${item.file.name}`}
                  className="grid size-8 place-items-center rounded-full bg-surface/95 text-ink-muted shadow-e1 ring-1 ring-line transition-colors hover:bg-danger-bg hover:text-danger-fg dark:bg-raised/95"
                >
                  <X aria-hidden="true" size={16} />
                </button>
                {ordered && items.length > 1 && item.status !== 'error' && (
                  <button
                    ref={(element) => {
                      if (element) handles.current.set(item.key, element);
                      else handles.current.delete(item.key);
                    }}
                    type="button"
                    aria-label={`Reorder ${item.file.name}, position ${index + 1} of ${items.length}`}
                    aria-pressed={isPicked}
                    aria-describedby="reorder-help"
                    onKeyDown={(event) => onHandleKey(event, index, item)}
                    onBlur={() => {
                      if (isPicked) setPicked(null);
                    }}
                    className="grid size-8 cursor-grab place-items-center rounded-full bg-surface/95 text-ink-muted shadow-e1 ring-1 ring-line hover:text-ink active:cursor-grabbing aria-pressed:bg-action aria-pressed:text-white dark:bg-raised/95"
                  >
                    <GripVertical aria-hidden="true" size={16} />
                  </button>
                )}
              </div>
            </li>
          );
        })}
        {canAddMore && (
          <li className="flex">
            <button
              type="button"
              onClick={onAdd}
              className="flex min-h-[236px] w-full flex-col items-center justify-center gap-3 rounded-md border-2 border-dashed border-line-strong text-ink-muted transition-colors hover:border-action hover:bg-primary-50/50 hover:text-link dark:hover:bg-primary-950/40"
            >
              <span className="grid size-12 place-items-center rounded-full bg-primary-50 text-primary-600 dark:bg-primary-950 dark:text-primary-300">
                <Plus aria-hidden="true" size={24} />
              </span>
              <span className="text-sm font-semibold">{addLabel}</span>
            </button>
          </li>
        )}
      </ol>
      <p id="reorder-help" className="sr-only">
        Press Space to pick up, arrow keys to move, Space to drop, Escape to cancel.
      </p>
    </>
  );
}
