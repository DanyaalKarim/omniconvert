/** Linear progress — OC-UXD-001 §5.9: 8 px track, moving sheen, indeterminate state. */
import { cn } from '@/lib/cn';

export function ProgressBar({
  value,
  label,
  className,
}: {
  /** 0–100, or null for indeterminate */
  value: number | null;
  label: string;
  className?: string;
}) {
  const determinate = value !== null;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={determinate ? Math.round(value) : undefined}
      className={cn('h-2 w-full overflow-hidden rounded-full bg-sunken', className)}
    >
      {determinate ? (
        <div
          className="h-full rounded-full bg-action bg-[linear-gradient(90deg,transparent,rgb(255_255_255/0.35),transparent)] bg-[length:200%_100%] transition-[width] duration-200 ease-standard animate-sheen"
          style={{ width: `${Math.max(2, Math.min(100, value))}%` }}
        />
      ) : (
        <div className="h-full w-2/5 rounded-full bg-action animate-indeterminate" />
      )}
    </div>
  );
}

/** Small ring for per-file upload progress (§5.9). */
export function ProgressRing({ value, size = 28 }: { value: number; size?: number }) {
  const r = (size - 4) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        strokeWidth="3"
        className="stroke-line"
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        strokeWidth="3"
        strokeLinecap="round"
        className="stroke-[var(--action-primary)] transition-[stroke-dashoffset] duration-200"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - value)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}
