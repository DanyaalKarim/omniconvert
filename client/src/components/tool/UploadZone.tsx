'use client';
/**
 * Upload zone — OC-UXD-001 §5.4. The XL button opens the file picker; files can also be
 * dropped on the zone or anywhere on the page (full-page overlay). Invalid files never
 * vanish silently: the caller shows why each one was refused.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { FilePlus2, ShieldCheck, Upload } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/Button';

/** Lets the hidden <input type=file> be opened from anywhere (the "Add files" tile too). */
export function useFilePicker(accept: string, multiple: boolean, onFiles: (files: File[]) => void) {
  const input = useRef<HTMLInputElement>(null);
  const element = (
    <input
      ref={input}
      type="file"
      accept={accept}
      multiple={multiple}
      tabIndex={-1}
      aria-hidden="true"
      className="sr-only"
      onChange={(event) => {
        const files = Array.from(event.target.files ?? []);
        event.target.value = '';
        if (files.length > 0) onFiles(files);
      }}
    />
  );
  return { open: () => input.current?.click(), element };
}

/** Full-page drop overlay: appears while files are dragged over the window. */
export function PageDropTarget({
  enabled,
  label,
  onFiles,
}: {
  enabled: boolean;
  label: (count: number) => string;
  onFiles: (files: File[]) => void;
}) {
  const [count, setCount] = useState<number | null>(null);
  const depth = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
    const onEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth.current += 1;
      setCount(event.dataTransfer?.items.length ?? 0);
    };
    const onOver = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    const onLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setCount(null);
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth.current = 0;
      setCount(null);
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length > 0) onFiles(files);
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [enabled, onFiles]);

  if (count === null) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[70] grid place-items-center bg-primary-950/40 p-6 backdrop-blur-[6px] animate-toast"
    >
      <div className="grid w-full max-w-xl place-items-center rounded-xl border-2 border-dashed border-primary-300 bg-surface/95 px-8 py-16 text-center shadow-e4 animate-breathe dark:bg-raised/95">
        <span className="grid size-20 place-items-center rounded-full bg-primary-50 text-primary-600 dark:bg-primary-950 dark:text-primary-300">
          <Upload size={36} strokeWidth={1.75} />
        </span>
        <p className="mt-6 type-h3 text-ink">{label(count)}</p>
      </div>
    </div>
  );
}

export function UploadZone({
  select,
  drop,
  limits,
  spokenLimits,
  onPick,
  onDropFiles,
  footer,
}: {
  select: string;
  drop: string;
  limits: string;
  spokenLimits: string;
  onPick: () => void;
  onDropFiles: (files: File[]) => void;
  footer?: ReactNode;
}) {
  const [over, setOver] = useState(false);
  const descriptionId = useId();

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setOver(false);
        onDropFiles(Array.from(event.dataTransfer.files));
      }}
      className={cn(
        'group relative isolate mx-auto flex w-full max-w-[760px] flex-col items-center overflow-hidden rounded-xl border-2 border-dashed px-6 py-12 text-center transition-[border-color,background-color] duration-150 md:px-10 md:py-16',
        over
          ? 'border-action bg-primary-50/70 animate-breathe dark:bg-primary-950/50'
          : 'border-line-strong bg-surface/70 hover:border-primary-400 dark:bg-raised/60'
      )}
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 aurora opacity-40 [--aurora-strength:0.35] [--bg-canvas:transparent]"
      />
      <span
        aria-hidden="true"
        className="relative grid size-20 place-items-center rounded-full bg-primary-50 text-primary-600 ring-8 ring-primary-50/50 transition-transform duration-200 group-hover:-translate-y-0.5 dark:bg-primary-950 dark:text-primary-300 dark:ring-primary-950/40"
      >
        <FilePlus2 size={36} strokeWidth={1.6} />
      </span>
      <Button
        variant="hero"
        size="xl"
        className="mt-8 w-full sm:w-auto"
        onClick={onPick}
        aria-describedby={descriptionId}
      >
        <span className="hidden sm:inline">{select}</span>
        <span className="sm:hidden">Choose files</span>
      </Button>
      <p className="mt-4 hidden text-ink-muted sm:block">{drop}</p>
      <p id={descriptionId} className="mt-3 type-caption text-ink-subtle tabular">
        <span aria-hidden="true">{limits}</span>
        <span className="sr-only">{spokenLimits}</span>
      </p>
      <p className="mt-8 flex items-center gap-2 text-sm text-ink-muted">
        <ShieldCheck aria-hidden="true" size={16} className="shrink-0 text-success-fg" />
        Private by design — files are deleted automatically after 2 hours
      </p>
      {footer}
    </div>
  );
}
