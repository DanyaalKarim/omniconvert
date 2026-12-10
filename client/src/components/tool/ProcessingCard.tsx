'use client';
/**
 * Processing — OC-UXD-001 §7.4: stage stepper, real progress, announced every 25 %,
 * progress in the tab title, and a way out (cancel while still queued).
 */
import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { ProgressBar } from '@/components/ui/Progress';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';

const STEPS = ['Uploading', 'Processing', 'Finalising'] as const;

export function ProcessingCard({
  busyLabel,
  stage,
  progress,
  fileSummary,
  onCancel,
  cancelling,
}: {
  busyLabel: string;
  /** 0 uploading, 1 processing, 2 finalising */
  stage: 0 | 1 | 2;
  progress: number | null;
  fileSummary: string;
  onCancel?: () => void;
  cancelling?: boolean;
}) {
  const [announcement, setAnnouncement] = useState('');
  const lastQuarter = useRef(-1);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (progress === null) return;
    const quarter = Math.floor(progress / 25);
    if (quarter > lastQuarter.current) {
      lastQuarter.current = quarter;
      setAnnouncement(`${busyLabel.replace('…', '')}, ${quarter * 25}% done`);
    }
  }, [progress, busyLabel]);

  useEffect(() => {
    const original = document.title;
    const pct = progress === null ? '' : `${Math.round(progress)}% · `;
    document.title = `${pct}${busyLabel.replace('…', '')} — OmniConvert`;
    return () => {
      document.title = original;
    };
  }, [progress, busyLabel]);

  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 15000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <section
      aria-labelledby="processing-heading"
      aria-busy="true"
      className="mx-auto w-full max-w-[640px] rounded-xl bg-surface p-8 shadow-e3 ring-1 ring-line hairline-top animate-rise md:p-10 dark:bg-raised"
    >
      <ol className="flex items-center gap-2" aria-label="Progress steps">
        {STEPS.map((step, index) => {
          const done = index < stage;
          const current = index === stage;
          return (
            <li
              key={step}
              className="flex flex-1 items-center gap-2"
              aria-current={current ? 'step' : undefined}
            >
              <span
                className={cn(
                  'grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold transition-colors duration-200',
                  done && 'bg-success-fill text-white',
                  current && 'bg-action text-white ring-4 ring-primary-100 dark:ring-primary-950',
                  !done && !current && 'bg-sunken text-ink-subtle ring-1 ring-line'
                )}
              >
                {done ? <Check aria-hidden="true" size={14} strokeWidth={3} /> : index + 1}
              </span>
              <span
                className={cn('text-sm font-semibold', current ? 'text-ink' : 'text-ink-subtle')}
              >
                {step}
                {done && <span className="sr-only"> (done)</span>}
              </span>
              {index < STEPS.length - 1 && (
                <span
                  aria-hidden="true"
                  className={cn('h-px flex-1', done ? 'bg-success-fill' : 'bg-line')}
                />
              )}
            </li>
          );
        })}
      </ol>

      <h2 id="processing-heading" className="mt-10 type-h3 text-ink">
        {busyLabel}
      </h2>
      <p className="mt-1 text-ink-muted">{fileSummary}</p>

      <div className="mt-6 flex items-center gap-4">
        <ProgressBar value={progress} label={busyLabel.replace('…', '')} className="flex-1" />
        <span className="w-12 text-right text-sm font-semibold text-ink tabular" aria-hidden="true">
          {progress === null ? '' : `${Math.round(progress)}%`}
        </span>
      </div>
      <p role="status" className="sr-only">
        {announcement}
      </p>

      <p className="mt-6 text-sm text-ink-subtle">
        {slow
          ? 'Still working — larger files take a little longer. You can keep this tab open.'
          : 'This usually takes a few seconds.'}
      </p>

      {onCancel && (
        <div className="mt-6">
          <Button
            variant="secondary"
            size="sm"
            onClick={onCancel}
            loading={cancelling}
            loadingText="Cancelling…"
          >
            Cancel
          </Button>
        </div>
      )}
    </section>
  );
}
