'use client';
/**
 * Text and password field — OC-UXD-001 §5.3: visible label, hint below, error in words linked
 * to the field (WCAG 3.3.1), and a show/hide button for passwords.
 */
import { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '@/lib/cn';

export function TextField({
  label,
  type,
  name,
  autoComplete,
  error,
  hint,
  optional,
  value,
  onChange,
  placeholder,
  inputMode,
  spellCheck,
}: {
  label: string;
  type: string;
  name: string;
  autoComplete: string;
  error?: string;
  hint?: string;
  optional?: boolean;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  inputMode?: 'text' | 'numeric';
  spellCheck?: boolean;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const isPassword = type === 'password';
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ');
  return (
    <div>
      <label htmlFor={id} className="type-label text-ink">
        {label}
        {optional && <span className="ml-1 font-normal text-ink-subtle">(optional)</span>}
      </label>
      <div className="relative mt-1.5">
        <input
          id={id}
          name={name}
          type={isPassword && visible ? 'text' : type}
          autoComplete={autoComplete}
          value={value}
          placeholder={placeholder}
          inputMode={inputMode}
          spellCheck={spellCheck}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={cn(
            'h-12 w-full rounded-sm border bg-surface px-4 text-base text-ink placeholder:text-ink-subtle focus:ring-4 focus:outline-none dark:bg-sunken',
            isPassword && 'pr-12',
            error
              ? 'border-danger-fg focus:ring-danger-bg'
              : 'border-line-strong focus:border-action focus:ring-primary-200 dark:focus:ring-primary-500/25'
          )}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setVisible((current) => !current)}
            aria-label={visible ? 'Hide password' : 'Show password'}
            aria-pressed={visible}
            className="absolute top-1/2 right-1 grid size-10 -translate-y-1/2 place-items-center rounded-sm text-ink-subtle hover:text-ink"
          >
            {visible ? (
              <EyeOff aria-hidden="true" size={18} />
            ) : (
              <Eye aria-hidden="true" size={18} />
            )}
          </button>
        )}
      </div>
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1.5 type-caption text-ink-subtle">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-sm text-danger-fg">
          {error}
        </p>
      )}
    </div>
  );
}
