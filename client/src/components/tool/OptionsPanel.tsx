'use client';
/** Options panel — OC-UXD-001 §5.11: options first, then the summary, primary action pinned last. */
import type { ReactNode } from 'react';
import type { ToolOption } from '@/lib/types';
import { OPTION_HELP, OPTION_VALUE_LABELS } from '@/lib/format';
import { SegmentedControl } from '@/components/ui/SegmentedControl';

export function OptionsPanel({
  title,
  options,
  values,
  onChange,
  summary,
  action,
  note,
}: {
  title: string;
  options: ToolOption[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
  summary: string;
  action: ReactNode;
  note?: ReactNode;
}) {
  return (
    <aside
      aria-label={`${title} options`}
      className="flex flex-col rounded-xl bg-surface shadow-e2 ring-1 ring-line hairline-top lg:sticky lg:top-24 dark:bg-raised"
    >
      <div className="border-b border-line px-6 py-5">
        <h2 className="type-h4 text-ink">{title}</h2>
      </div>
      <div className="space-y-6 px-6 py-6">
        {options.length === 0 ? (
          <p className="text-sm text-ink-muted">
            No settings needed — files are combined in the order shown. Drag tiles, or use the grip
            handle with the keyboard, to change the order.
          </p>
        ) : (
          options.map((option) => (
            <div key={option.key}>
              <SegmentedControl
                label={option.label}
                value={values[option.key] ?? option.default}
                onChange={(value) => onChange(option.key, value)}
                describedBy={`help-${option.key}`}
                options={option.values.map((value) => ({
                  value,
                  label: OPTION_VALUE_LABELS[value] ?? value,
                }))}
              />
              {OPTION_HELP[option.key] && (
                <p id={`help-${option.key}`} className="mt-2 type-caption text-ink-subtle">
                  {OPTION_HELP[option.key]}
                </p>
              )}
            </div>
          ))
        )}
        {note}
      </div>
      <div className="mt-auto space-y-3 border-t border-line bg-sunken/60 px-6 py-5 dark:bg-sunken/40">
        <p className="text-sm font-medium text-ink-muted tabular" aria-live="polite">
          {summary}
        </p>
        {action}
      </div>
    </aside>
  );
}
