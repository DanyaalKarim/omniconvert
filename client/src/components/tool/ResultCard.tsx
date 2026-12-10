'use client';
/**
 * Result — OC-UXD-001 §7.5: confirmation, one XL download, "Delete now" (with confirmation),
 * a live countdown to automatic deletion, quality notes, and what to do next.
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Check, Download, FileText, RotateCcw, Timer, Trash2 } from 'lucide-react';
import type { Task, Tool } from '@/lib/types';
import { api } from '@/lib/api';
import { formatBytes, formatRemaining } from '@/lib/format';
import { ToolGlyph } from '@/lib/icons';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { cn } from '@/lib/cn';

function useNow(intervalMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export function ResultCard({
  task,
  readyLabel,
  nextTools,
  onDeleteNow,
  deleting,
  onStartOver,
}: {
  task: Task;
  readyLabel: string;
  nextTools: Tool[];
  onDeleteNow: () => Promise<void>;
  deleting: boolean;
  onStartOver: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const now = useNow(30000);
  const output = task.outputs[0];
  const remaining = task.expiresAt ? new Date(task.expiresAt).getTime() - now : null;
  const expired = remaining !== null && remaining <= 0;
  const soon = remaining !== null && remaining < 10 * 60000;

  return (
    <section aria-labelledby="result-heading" className="mx-auto w-full max-w-[720px] animate-rise">
      <div className="rounded-xl bg-surface p-8 text-center shadow-e3 ring-1 ring-line hairline-top md:p-12 dark:bg-raised">
        <span className="relative mx-auto grid size-20 place-items-center rounded-full bg-success-bg text-success-fg">
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full ring-8 ring-success-fill/10"
          />
          <Check aria-hidden="true" size={40} strokeWidth={2.5} className="animate-rise" />
        </span>
        <h2 id="result-heading" tabIndex={-1} className="mt-6 type-display text-ink outline-none">
          {readyLabel}
        </h2>

        {output && (
          <div className="mx-auto mt-8 flex max-w-md items-center gap-4 rounded-lg bg-sunken p-4 text-left ring-1 ring-line">
            <span className="grid size-12 shrink-0 place-items-center rounded-md bg-[#fdecec] text-[#c0262d] dark:bg-danger-bg dark:text-danger-fg">
              <FileText aria-hidden="true" size={24} strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <p className="truncate font-semibold text-ink" title={output.name}>
                {output.name}
              </p>
              <p className="text-sm text-ink-muted tabular">
                {output.pageCount
                  ? `${output.pageCount} ${output.pageCount === 1 ? 'page' : 'pages'} · `
                  : ''}
                {formatBytes(output.sizeBytes)}
              </p>
            </div>
          </div>
        )}

        <div className="mt-8 flex flex-col items-center gap-3">
          {expired ? (
            <Callout
              tone="warning"
              title="These files have been deleted"
              className="w-full text-left"
            >
              Files are kept for 2 hours only. Start over to make a new one.
            </Callout>
          ) : (
            <a
              href={api.downloadUrl(task.id)}
              download={output?.name}
              className={buttonClasses({
                variant: 'hero',
                size: 'xl',
                className: 'w-full sm:w-auto sm:min-w-72',
              })}
            >
              <Download aria-hidden="true" />
              Download PDF
            </a>
          )}
          {!expired && (
            <Button
              variant="dangerGhost"
              size="sm"
              icon={<Trash2 aria-hidden="true" />}
              onClick={() => setConfirming(true)}
            >
              Delete now
            </Button>
          )}
        </div>

        {remaining !== null && !expired && (
          <p
            className={cn(
              'mt-6 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium tabular',
              soon ? 'bg-warning-bg text-warning-fg' : 'text-ink-muted'
            )}
          >
            <Timer aria-hidden="true" size={16} />
            Files are deleted automatically in {formatRemaining(remaining)}
          </p>
        )}

        {task.notes.length > 0 && (
          <div className="mt-8 space-y-3 text-left">
            {task.notes.map((note) => (
              <Callout key={note.code} tone="info" title="Good to know">
                {note.message}
                {note.fonts && note.fonts.length > 0 && (
                  <ul className="mt-2 list-disc pl-5">
                    {note.fonts.map((font) => (
                      <li key={font.requested}>
                        {font.requested} → {font.replacement ?? 'a similar font'}
                      </li>
                    ))}
                  </ul>
                )}
              </Callout>
            ))}
          </div>
        )}
      </div>

      {nextTools.length > 0 && (
        <div className="mt-10">
          <h3 className="type-overline text-ink-subtle">Continue with</h3>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {nextTools.map((tool) => (
              <li key={tool.slug}>
                <Link
                  href={`/tools/${tool.slug}`}
                  className="flex items-center gap-3 rounded-lg bg-surface p-4 shadow-e1 ring-1 ring-line transition-shadow hover:shadow-e2 dark:bg-raised"
                >
                  <ToolGlyph slug={tool.slug} category={tool.category} size="sm" />
                  <span className="min-w-0">
                    <span className="block font-semibold text-ink">{tool.name}</span>
                    <span className="block truncate text-sm text-ink-muted">{tool.summary}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-8 text-center">
        <Button variant="ghost" icon={<RotateCcw aria-hidden="true" />} onClick={onStartOver}>
          Start over
        </Button>
      </div>

      <ConfirmDialog
        open={confirming}
        title="Delete these files now?"
        description="Your uploads and the result are removed from our servers straight away. This can't be undone."
        confirmLabel="Delete now"
        busyLabel="Deleting…"
        busy={deleting}
        destructive
        onCancel={() => setConfirming(false)}
        onConfirm={async () => {
          await onDeleteNow();
          setConfirming(false);
        }}
      />
    </section>
  );
}
