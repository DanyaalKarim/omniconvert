'use client';
/**
 * Command palette (SRS FR-NAV-03, OC-UXD-001 §8.5): Ctrl/⌘+K anywhere, or "/" when not typing.
 * Finds tools by name or by what people call the job ("combine", "shrink", "docx") and runs a
 * few actions. A modal <dialog> with the ARIA combobox pattern: arrows move, Enter opens,
 * Esc closes and focus returns to where it was.
 */
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Crown,
  CornerDownLeft,
  LayoutDashboard,
  LogIn,
  LogOut,
  Moon,
  Search,
  Settings,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import type { Catalogue } from '@/lib/types';
import { searchTools } from '@/lib/search';
import { ToolGlyph } from '@/lib/icons';
import { Badge } from '@/components/ui/Badge';
import { cn } from '@/lib/cn';
import { useSession } from './SessionProvider';
import { useTheme } from './ThemeProvider';

type Entry = {
  id: string;
  label: string;
  hint?: string;
  group: 'Tools' | 'Go to' | 'Actions';
  icon: React.ReactNode;
  badge?: React.ReactNode;
  run: () => void;
};

function isTyping(target: EventTarget | null) {
  const element = target as HTMLElement | null;
  return (
    !!element && (/^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName) || element.isContentEditable)
  );
}

export function useCommandPaletteShortcut(open: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const commandK = event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey);
      // On the home page "/" belongs to the hero search field (it filters the grid in place).
      const slash =
        event.key === '/' && !isTyping(event.target) && !document.getElementById('hero-search');
      if (!commandK && !slash) return;
      event.preventDefault();
      open();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
}

export function CommandPalette({
  open,
  onClose,
  catalogue,
}: {
  open: boolean;
  onClose: () => void;
  catalogue: Catalogue;
}) {
  const router = useRouter();
  const { user, signOut } = useSession();
  const { preference, setPreference } = useTheme();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      element.showModal();
      input.current?.focus();
    }
    if (!open && element.open) element.close();
  }, [open]);

  const entries = useMemo<Entry[]>(() => {
    const close = (action: () => void) => () => {
      onClose();
      setQuery('');
      action();
    };
    const go = (href: string) => close(() => router.push(href));
    const tools: Entry[] = searchTools(catalogue.tools, query)
      .slice(0, query ? 8 : 6)
      .map((tool) => ({
        id: `tool-${tool.slug}`,
        label: tool.name,
        hint: tool.summary,
        group: 'Tools',
        icon: <ToolGlyph slug={tool.slug} category={tool.category} size="sm" />,
        badge:
          tool.status !== 'available' ? (
            <Badge tone="soon">{tool.status === 'unavailable' ? 'Unavailable' : 'Soon'}</Badge>
          ) : tool.minPlan === 'premium' ? (
            <Badge tone="premium">Premium</Badge>
          ) : undefined,
        run: go(`/tools/${tool.slug}`),
      }));
    const dark = preference === 'dark';
    const actions: Entry[] = [
      ...(user
        ? [
            {
              id: 'dashboard',
              label: 'Dashboard',
              hint: 'Your history and limits',
              group: 'Go to' as const,
              icon: <LayoutDashboard aria-hidden="true" size={18} />,
              run: go('/dashboard'),
            },
            {
              id: 'settings',
              label: 'Account settings',
              hint: 'Profile, password, appearance',
              group: 'Go to' as const,
              icon: <Settings aria-hidden="true" size={18} />,
              run: go('/account'),
            },
          ]
        : [
            {
              id: 'login',
              label: 'Log in',
              group: 'Go to' as const,
              icon: <LogIn aria-hidden="true" size={18} />,
              run: go('/login'),
            },
          ]),
      {
        id: 'pricing',
        label: user?.plan === 'premium' ? 'Your plan' : 'Pricing and Premium',
        group: 'Go to',
        icon: <Crown aria-hidden="true" size={18} />,
        run: go(user?.plan === 'premium' ? '/account?tab=plan' : '/pricing'),
      },
      {
        id: 'security',
        label: 'Security & privacy',
        group: 'Go to',
        icon: <ShieldCheck aria-hidden="true" size={18} />,
        run: go('/security'),
      },
      {
        id: 'theme',
        label: dark ? 'Switch to light theme' : 'Switch to dark theme',
        group: 'Actions',
        icon: dark ? <Sun aria-hidden="true" size={18} /> : <Moon aria-hidden="true" size={18} />,
        run: close(() => setPreference(dark ? 'light' : 'dark')),
      },
      ...(user
        ? [
            {
              id: 'signout',
              label: 'Sign out',
              group: 'Actions' as const,
              icon: <LogOut aria-hidden="true" size={18} />,
              run: close(() => void signOut()),
            },
          ]
        : []),
    ];
    const q = query.trim().toLowerCase();
    return [
      ...tools,
      ...actions.filter(
        (entry) =>
          !q || entry.label.toLowerCase().includes(q) || entry.hint?.toLowerCase().includes(q)
      ),
    ];
  }, [catalogue.tools, query, user, preference, router, onClose, setPreference, signOut]);

  const current = Math.min(active, Math.max(entries.length - 1, 0));

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (entries.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current + step + entries.length) % entries.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      entries[current]?.run();
    }
  }

  useEffect(() => {
    document.getElementById(`${listId}-${current}`)?.scrollIntoView({ block: 'nearest' });
  }, [current, listId]);

  let lastGroup = '';
  return (
    <dialog
      ref={dialog}
      aria-label="Search tools and actions"
      onClose={() => {
        onClose();
        setQuery('');
        setActive(0);
      }}
      onClick={(event) => event.target === dialog.current && onClose()}
      className="m-0 mx-auto mt-[12vh] w-[min(640px,calc(100vw-2rem))] max-w-none overflow-hidden rounded-xl bg-surface p-0 text-ink shadow-e4 ring-1 ring-line backdrop:bg-neutral-950/50 backdrop:backdrop-blur-sm dark:bg-raised"
    >
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search aria-hidden="true" className="size-5 shrink-0 text-ink-subtle" />
        <input
          ref={input}
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={entries.length ? `${listId}-${current}` : undefined}
          aria-autocomplete="list"
          aria-label="Search tools and actions"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="Search tools, e.g. “combine” or “shrink”"
          className="h-14 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-subtle"
        />
        <kbd className="hidden rounded-sm bg-sunken px-1.5 py-0.5 text-xs text-ink-subtle ring-1 ring-line sm:block">
          Esc
        </kbd>
      </div>
      <ul
        id={listId}
        role="listbox"
        aria-label="Results"
        className="max-h-[min(60vh,440px)] overflow-y-auto p-2"
      >
        {entries.length === 0 && (
          <li role="presentation" className="px-3 py-8 text-center text-ink-muted">
            No tools or actions match “{query}”.
          </li>
        )}
        {entries.map((entry, index) => {
          const heading = entry.group !== lastGroup ? entry.group : null;
          lastGroup = entry.group;
          return (
            <li key={entry.id} role="presentation">
              {heading && (
                <p role="presentation" className="px-3 pt-3 pb-1.5 type-overline text-ink-subtle">
                  {heading}
                </p>
              )}
              <div
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === current}
                onMouseMove={() => index !== current && setActive(index)}
                onClick={entry.run}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-md px-3 py-2.5',
                  index === current ? 'bg-sunken' : ''
                )}
              >
                <span className="grid size-8 shrink-0 place-items-center text-ink-muted">
                  {entry.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">{entry.label}</span>
                  {entry.hint && (
                    <span className="block truncate text-xs text-ink-subtle">{entry.hint}</span>
                  )}
                </span>
                {entry.badge}
                {index === current && (
                  <CornerDownLeft
                    aria-hidden="true"
                    size={16}
                    className="shrink-0 text-ink-subtle"
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="border-t border-line px-4 py-2.5 type-caption text-ink-subtle">
        <kbd className="font-sans">↑</kbd> <kbd className="font-sans">↓</kbd> to move ·{' '}
        <kbd className="font-sans">Enter</kbd> to open · <kbd className="font-sans">Esc</kbd> to
        close
      </p>
    </dialog>
  );
}
