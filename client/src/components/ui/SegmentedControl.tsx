'use client';
/**
 * Segmented control — OC-UXD-001 §5.2: a radio group in a pill. Arrow keys move the choice
 * (roving tabindex), as in a native radio group.
 */
import { useId, useRef, type KeyboardEvent } from 'react';
import { cn } from '@/lib/cn';

export function SegmentedControl({
  label,
  value,
  options,
  onChange,
  describedBy,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  describedBy?: string;
}) {
  const labelId = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const index = Math.max(
    0,
    options.findIndex((option) => option.value === value)
  );

  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  }

  return (
    <div>
      <span id={labelId} className="type-label text-ink">
        {label}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        aria-describedby={describedBy}
        onKeyDown={onKeyDown}
        className="mt-2 flex rounded-full bg-sunken p-1 ring-1 ring-line ring-inset"
      >
        {options.map((option, i) => {
          const selected = i === index;
          return (
            <button
              key={option.value}
              ref={(element) => {
                refs.current[i] = element;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(option.value)}
              className={cn(
                'h-9 flex-1 rounded-full px-3 text-sm font-semibold transition-[background-color,color,box-shadow] duration-150 pointer-coarse:h-11',
                selected
                  ? 'bg-surface text-ink shadow-e1 dark:bg-raised'
                  : 'text-ink-muted hover:text-ink'
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
