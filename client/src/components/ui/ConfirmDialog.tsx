'use client';
/**
 * Confirmation dialog — OC-UXD-001 §5.7. Uses the native <dialog>: focus moves in and is
 * trapped, Esc cancels, and focus returns to the trigger on close.
 */
import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { Button } from './Button';

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  busyLabel,
  busy = false,
  destructive = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  busyLabel?: string;
  busy?: boolean;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      className="m-auto w-[min(400px,calc(100vw-32px))] rounded-xl bg-surface p-8 text-ink shadow-e4 hairline-top open:animate-rise backdrop:bg-neutral-950/55 backdrop:backdrop-blur-sm dark:bg-raised"
    >
      <div className="flex items-start justify-between gap-4">
        <h2 id={titleId} className="type-h4">
          {title}
        </h2>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          aria-label="Close"
          className="-mt-1 -mr-2 grid size-10 place-items-center rounded-md text-ink-muted hover:bg-sunken hover:text-ink"
        >
          <X aria-hidden="true" size={20} />
        </button>
      </div>
      <p id={descriptionId} className="mt-2 text-ink-muted">
        {description}
      </p>
      <div className="mt-8 flex justify-end gap-3">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant={destructive ? 'destructive' : 'primary'}
          onClick={onConfirm}
          loading={busy}
          loadingText={busyLabel}
        >
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
