/** Badges — OC-UXD-001 §5.10. Colour is never the only signal: badges always carry text. */
import { Crown } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

const TONES = {
  new: 'bg-primary-50 text-primary-700 dark:bg-primary-950 dark:text-primary-300',
  premium: 'bg-gold-100 text-gold-700 dark:bg-gold-700/20 dark:text-gold-400',
  soon: 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300',
  success: 'bg-success-bg text-success-fg',
  warning: 'bg-warning-bg text-warning-fg',
  danger: 'bg-danger-bg text-danger-fg',
  info: 'bg-info-bg text-info-fg',
} as const;

export function Badge({
  tone,
  children,
  className,
}: {
  tone: keyof typeof TONES;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-xs px-2 py-0.5 type-caption font-semibold',
        TONES[tone],
        className
      )}
    >
      {tone === 'premium' && <Crown aria-hidden="true" size={12} strokeWidth={2} />}
      {children}
    </span>
  );
}
