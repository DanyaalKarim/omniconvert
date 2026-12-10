/**
 * Buttons — OC-UXD-001 §5.1. One primary per view; label is verb + object.
 * A disabled button that carries `disabledReason` stays focusable and explains itself
 * (SRS FR-CORE-16), instead of silently ignoring the user.
 */
import Link from 'next/link';
import { LoaderCircle } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/cn';

type Variant =
  'primary' | 'hero' | 'secondary' | 'ghost' | 'destructive' | 'dangerGhost' | 'premium';
type Size = 'xl' | 'lg' | 'md' | 'sm';

const BASE =
  'relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap font-semibold ' +
  'transition-[background-color,box-shadow,transform,color,border-color] duration-150 ease-standard ' +
  'active:scale-[0.98] motion-reduce:active:scale-100';

const SIZES: Record<Size, string> = {
  xl: 'h-16 rounded-xl px-8 text-lg [&_svg]:size-6',
  lg: 'h-13 rounded-md px-6 text-base [&_svg]:size-5',
  md: 'h-11 rounded-md px-5 text-[15px] [&_svg]:size-5',
  sm: 'h-9 rounded-sm px-3.5 text-sm [&_svg]:size-4 pointer-coarse:h-11',
};

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-action text-white shadow-e1 hover:-translate-y-px hover:bg-action-hover hover:shadow-e2 active:bg-action-press active:shadow-none',
  hero: 'indigo-sheen text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25),var(--shadow-e2)] hover:-translate-y-px hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.25),var(--shadow-e3)] dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_0_32px_rgb(106_79_240/0.3)] active:shadow-none',
  secondary:
    'border border-line-strong bg-surface text-ink hover:-translate-y-px hover:bg-sunken hover:shadow-e1 dark:bg-raised dark:hover:bg-raised/70',
  ghost: 'text-link hover:bg-primary-50 dark:hover:bg-primary-950/70',
  destructive: 'bg-danger-solid text-white hover:bg-[#a51f25] active:bg-[#8d1a1f]',
  dangerGhost: 'text-danger-fg hover:bg-danger-bg',
  premium:
    'champagne text-neutral-900 shadow-e1 hover:-translate-y-px hover:shadow-e2 active:shadow-none',
};

const DISABLED =
  'cursor-not-allowed opacity-40 hover:translate-y-0 hover:shadow-none active:scale-100';

export function buttonClasses({
  variant = 'primary',
  size = 'md',
  disabled = false,
  className,
}: {
  variant?: Variant;
  size?: Size;
  disabled?: boolean;
  className?: string;
}) {
  return cn(BASE, SIZES[size], VARIANTS[variant], disabled && DISABLED, className);
}

type ButtonProps = Omit<ComponentProps<'button'>, 'disabled'> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  loadingText?: string;
  disabled?: boolean;
  /** Shown as the button's description when disabled; keeps it focusable (FR-CORE-16). */
  disabledReason?: string;
  icon?: ReactNode;
  iconRight?: ReactNode;
};

export function Button({
  variant,
  size,
  loading = false,
  loadingText,
  disabled = false,
  disabledReason,
  icon,
  iconRight,
  className,
  children,
  onClick,
  type = 'button',
  ...rest
}: ButtonProps) {
  const inactive = disabled || loading;
  return (
    <button
      type={type}
      aria-disabled={inactive || undefined}
      aria-busy={loading || undefined}
      title={disabled ? disabledReason : undefined}
      // Truly disabled only when there is no reason to explain; otherwise stay focusable.
      disabled={disabled && !disabledReason}
      onClick={(event) => {
        if (inactive) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
      className={buttonClasses({ variant, size, disabled: inactive && !loading, className })}
      {...rest}
    >
      {loading ? (
        <>
          <LoaderCircle aria-hidden="true" className="animate-spin" />
          <span>{loadingText ?? children}</span>
        </>
      ) : (
        <>
          {icon}
          {children}
          {iconRight}
        </>
      )}
    </button>
  );
}

export function ButtonLink({
  href,
  variant,
  size,
  className,
  children,
  icon,
  iconRight,
  ...rest
}: ComponentProps<typeof Link> & {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  iconRight?: ReactNode;
}) {
  return (
    <Link href={href} className={buttonClasses({ variant, size, className })} {...rest}>
      {icon}
      {children}
      {iconRight}
    </Link>
  );
}
