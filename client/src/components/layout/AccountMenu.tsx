'use client';
/**
 * Signed-in account menu in the header — OC-UXD-001 §5.6: avatar + name opens a menu with
 * Dashboard, Account settings and Sign out. Keyboard: Enter/Space opens, arrows move,
 * Esc closes and returns focus to the button (WAI-ARIA menu button pattern).
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Crown, LayoutDashboard, LogOut, UserRound } from 'lucide-react';
import type { User } from '@/lib/types';
import { cn } from '@/lib/cn';

export function Avatar({ user, size = 'md' }: { user: User; size?: 'md' | 'lg' }) {
  const initial = (user.name ?? user.email).trim().charAt(0).toUpperCase();
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid shrink-0 place-items-center rounded-full bg-primary-100 font-display font-bold text-primary-700 dark:bg-primary-950 dark:text-primary-300',
        size === 'md' ? 'size-9 text-sm' : 'size-14 text-xl',
        user.plan === 'premium' && 'ring-2 ring-gold-500 ring-offset-2 ring-offset-canvas'
      )}
    >
      {initial}
    </span>
  );
}

const LINKS = [
  { href: '/dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { href: '/account', label: 'Account settings', Icon: UserRound },
] as const;

export function AccountMenu({ user, onSignOut }: { user: User; onSignOut: () => Promise<void> }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    if (!open) return;
    items.current[0]?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open]);

  const itemClass =
    'flex w-full items-center gap-3 rounded-sm px-3 py-2 text-left text-sm font-medium text-ink outline-none hover:bg-sunken focus-visible:bg-sunken';

  return (
    <div
      ref={root}
      className="relative"
      onKeyDown={(event) => {
        if (!open) return;
        if (event.key === 'Escape') {
          setOpen(false);
          button.current?.focus();
          return;
        }
        if (event.key === 'Tab') {
          setOpen(false);
          return;
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const list = items.current.filter(Boolean) as HTMLElement[];
        const index = list.indexOf(document.activeElement as HTMLElement);
        const next =
          event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? list.length - 1
              : (index + (event.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
        list[next]?.focus();
      }}
    >
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account menu for ${user.name ?? user.email}`}
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-2 rounded-full py-1 pr-2.5 pl-1 transition-colors hover:bg-sunken aria-expanded:bg-sunken"
      >
        <Avatar user={user} />
        <span className="hidden max-w-40 truncate text-sm font-medium text-ink xl:block">
          {user.name ?? user.email}
        </span>
        {user.plan === 'premium' && <Crown aria-hidden="true" className="size-4 text-gold-600" />}
        <ChevronDown
          aria-hidden="true"
          size={16}
          className={cn('text-ink-subtle transition-transform', open && 'rotate-180')}
        />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Account"
          className="absolute right-0 z-50 mt-2 w-64 rounded-lg bg-surface p-1.5 shadow-e3 ring-1 ring-line animate-toast dark:bg-raised"
        >
          <div className="border-b border-line px-3 pt-2 pb-3" role="none">
            <p className="truncate text-sm font-semibold text-ink">{user.name ?? 'Your account'}</p>
            <p className="truncate type-caption text-ink-subtle">{user.email}</p>
          </div>
          <div className="pt-1.5" role="none">
            {LINKS.map(({ href, label, Icon }, index) => (
              <Link
                key={href}
                href={href}
                role="menuitem"
                ref={(element) => {
                  items.current[index] = element;
                }}
                onClick={() => setOpen(false)}
                className={itemClass}
              >
                <Icon aria-hidden="true" size={16} className="text-ink-muted" />
                {label}
              </Link>
            ))}
            <button
              type="button"
              role="menuitem"
              ref={(element) => {
                items.current[LINKS.length] = element;
              }}
              onClick={async () => {
                setOpen(false);
                await onSignOut();
                router.push('/');
              }}
              className={itemClass}
            >
              <LogOut aria-hidden="true" size={16} className="text-ink-muted" />
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
