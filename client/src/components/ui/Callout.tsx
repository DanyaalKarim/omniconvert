/** Inline feedback banner — OC-UXD-001 §5.8 (preferred over toasts when tied to a place). */
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

const TONES = {
  info: { box: 'bg-info-bg text-info-fg', Icon: Info },
  success: { box: 'bg-success-bg text-success-fg', Icon: CircleCheck },
  warning: { box: 'bg-warning-bg text-warning-fg', Icon: TriangleAlert },
  danger: { box: 'bg-danger-bg text-danger-fg', Icon: CircleAlert },
} as const;

export function Callout({
  tone,
  title,
  children,
  action,
  className,
  role,
}: {
  tone: keyof typeof TONES;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
  role?: 'alert' | 'status';
}) {
  const { box, Icon } = TONES[tone];
  return (
    <div role={role} className={cn('flex gap-3 rounded-md p-4', box, className)}>
      <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0" strokeWidth={2} />
      <div className="min-w-0 flex-1">
        <p className="type-label">{title}</p>
        {children && <div className="mt-1 text-sm leading-5 text-ink-muted">{children}</div>}
        {action && <div className="mt-3 flex flex-wrap gap-2">{action}</div>}
      </div>
    </div>
  );
}
