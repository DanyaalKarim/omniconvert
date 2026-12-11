'use client';
/**
 * Result — OC-UXD-001 §7.5: confirmation, one XL download, "Delete now" (with confirmation),
 * a live countdown to automatic deletion, quality notes, and what to do next.
 */
import Link from 'next/link';
import { useState } from 'react';
import {
  Check,
  Download,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  Presentation,
  RotateCcw,
  Timer,
  Trash2,
} from 'lucide-react';
import type { Task, Tool } from '@/lib/types';
import { api } from '@/lib/api';
import { formatBytes, formatRemaining } from '@/lib/format';
import { useNow } from '@/lib/useNow';
import { ToolGlyph } from '@/lib/icons';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { cn } from '@/lib/cn';
import { ShareLinkPanel } from './ShareLinkPanel';

/** What the download is, by type: label, icon and tile colours. */
const KINDS = {
  'application/zip': {
    label: 'ZIP',
    Icon: FileArchive,
    tint: 'bg-[#fff4e0] text-[#8a5300] dark:bg-warning-bg dark:text-warning-fg',
  },
  'image/jpeg': {
    label: 'JPG',
    Icon: FileImage,
    tint: 'bg-[#e9f4fd] text-[#1d6fb8] dark:bg-info-bg dark:text-info-fg',
  },
  'application/pdf': {
    label: 'PDF',
    Icon: FileText,
    tint: 'bg-[#fdecec] text-[#c0262d] dark:bg-danger-bg dark:text-danger-fg',
  },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    label: 'Word',
    Icon: FileText,
    tint: 'bg-[#e8f0fd] text-[#1f4fb0] dark:bg-info-bg dark:text-info-fg',
  },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    label: 'Excel',
    Icon: FileSpreadsheet,
    tint: 'bg-[#e6f6ec] text-[#16733e] dark:bg-success-bg dark:text-success-fg',
  },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': {
    label: 'PowerPoint',
    Icon: Presentation,
    tint: 'bg-[#fdeee6] text-[#b5481a] dark:bg-warning-bg dark:text-warning-fg',
  },
  'text/markdown': {
    label: 'Markdown',
    Icon: FileText,
    tint: 'bg-sunken text-ink dark:bg-sunken dark:text-ink',
  },
} as const;

const NOTE_TITLES: Record<string, string> = {
  BEST_EFFORT: 'Best-effort conversion',
  TOOL_REPORT: 'What we did',
};

/** Notes with the same code are shown together, as one list. */
function groupNotes(notes: Task['notes']) {
  const groups: { code: string; notes: Task['notes'] }[] = [];
  for (const note of notes) {
    const group = groups.find((candidate) => candidate.code === note.code);
    if (group) group.notes.push(note);
    else groups.push({ code: note.code, notes: [note] });
  }
  return groups;
}

/** "4.2 MB → 1.1 MB, 74 % smaller" for Compress PDF (FR-T04-02). */
function savingsLine(task: Task): { text: string; saved: boolean } | null {
  if (task.tool !== 'compress-pdf' || task.outputs.length !== 1) return null;
  const before = task.inputFiles.reduce((sum, file) => sum + file.sizeKb * 1024, 0);
  const after = task.outputs[0].sizeBytes;
  if (!before || !after) return null;
  const percent = Math.round((1 - after / before) * 100);
  if (percent < 1) {
    return { text: 'This PDF was already well compressed, so it is unchanged.', saved: false };
  }
  return {
    text: `${formatBytes(before)} → ${formatBytes(after)} · ${percent}% smaller`,
    saved: true,
  };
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
  const kind =
    KINDS[(output?.mimeType ?? 'application/pdf') as keyof typeof KINDS] ??
    KINDS['application/pdf'];
  const savings = savingsLine(task);
  const remaining =
    task.expiresAt && now !== null ? new Date(task.expiresAt).getTime() - now : null;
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
            <span className={cn('grid size-12 shrink-0 place-items-center rounded-md', kind.tint)}>
              <kind.Icon aria-hidden="true" size={24} strokeWidth={1.75} />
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

        {savings && (
          <p
            className={cn(
              'mt-4 text-base tabular',
              savings.saved ? 'font-semibold text-success-fg' : 'text-ink-muted'
            )}
          >
            {savings.text}
          </p>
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
              Download {kind.label}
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

        {!expired && <ShareLinkPanel task={task} />}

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
            {groupNotes(task.notes).map((group) => (
              <Callout
                key={group.code}
                tone={group.code === 'BEST_EFFORT' ? 'warning' : 'info'}
                title={NOTE_TITLES[group.code] ?? 'Good to know'}
              >
                {group.notes.length === 1 ? (
                  group.notes[0].message
                ) : (
                  <ul className="list-disc space-y-1 pl-5">
                    {group.notes.map((note, index) => (
                      <li key={index}>{note.message}</li>
                    ))}
                  </ul>
                )}
                {group.notes.flatMap((note) => note.fonts ?? []).length > 0 && (
                  <ul className="mt-2 list-disc pl-5">
                    {group.notes
                      .flatMap((note) => note.fonts ?? [])
                      .map((font) => (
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
