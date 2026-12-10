'use client';
/** System / Light / Dark menu (OC-UXD-001 §4.7, §5.6). */
import { useEffect, useRef, useState } from 'react';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useTheme, type ThemePreference } from './ThemeProvider';
import { useSession } from './SessionProvider';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';

const CHOICES: { value: ThemePreference; label: string; Icon: typeof Sun }[] = [
  { value: 'system', label: 'System', Icon: Monitor },
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
];

export function ThemeToggle() {
  const { preference, setPreference } = useTheme();
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const current = CHOICES.find((choice) => choice.value === preference) ?? CHOICES[0];

  useEffect(() => {
    if (!open) return;
    items.current[CHOICES.indexOf(current)]?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open, current]);

  return (
    <div
      ref={root}
      className="relative"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          setOpen(false);
          root.current?.querySelector<HTMLButtonElement>('button')?.focus();
        }
        if (!open || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
        event.preventDefault();
        const index = items.current.indexOf(document.activeElement as HTMLButtonElement);
        const next =
          (index + (event.key === 'ArrowDown' ? 1 : -1) + CHOICES.length) % CHOICES.length;
        items.current[next]?.focus();
      }}
    >
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Theme: ${current.label}`}
        onClick={() => setOpen((value) => !value)}
        className="grid size-10 place-items-center rounded-md text-ink-muted transition-colors hover:bg-sunken hover:text-ink pointer-coarse:size-11"
      >
        <current.Icon aria-hidden="true" size={20} strokeWidth={1.75} />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Theme"
          className="absolute right-0 z-50 mt-2 w-44 rounded-lg bg-surface p-1.5 shadow-e3 ring-1 ring-line animate-toast dark:bg-raised"
        >
          {CHOICES.map((choice, index) => (
            <button
              key={choice.value}
              ref={(element) => {
                items.current[index] = element;
              }}
              type="button"
              role="menuitemradio"
              aria-checked={preference === choice.value}
              onClick={() => {
                setPreference(choice.value);
                setOpen(false);
                // Signed in: remember it on the account too, so other devices follow.
                if (user) void api.updateAccount({ themePreference: choice.value }).catch(() => {});
              }}
              className={cn(
                'flex w-full items-center gap-3 rounded-sm px-3 py-2 text-left text-sm font-medium text-ink hover:bg-sunken focus-visible:bg-sunken',
                preference === choice.value && 'text-link'
              )}
            >
              <choice.Icon aria-hidden="true" size={16} />
              <span className="flex-1">{choice.label}</span>
              {preference === choice.value && <Check aria-hidden="true" size={16} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
