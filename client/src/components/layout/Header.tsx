'use client';
/**
 * Header — OC-UXD-001 §5.6: 72 px, becomes a 64 px glass bar after 8 px of scroll.
 * Logo · top tools · "All tools" mega-menu (opens on click, Esc / outside click closes,
 * search at the top) · search (command palette, Ctrl/⌘+K) · theme · Log in / Sign up or the
 * account menu.
 * Mobile: logo + menu button opening a full-height sheet.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, LayoutDashboard, LogOut, Menu, Search, UserRound, X } from 'lucide-react';
import type { Catalogue, Tool } from '@/lib/types';
import { ToolGlyph } from '@/lib/icons';
import { Logo } from '@/components/ui/Logo';
import { Badge } from '@/components/ui/Badge';
import { ButtonLink } from '@/components/ui/Button';
import { ThemeToggle } from './ThemeToggle';
import { useSession } from './SessionProvider';
import { AccountMenu, Avatar } from './AccountMenu';
import { cn } from '@/lib/cn';
import { searchTools } from '@/lib/search';
import { CommandPalette, useCommandPaletteShortcut } from './CommandPalette';

function useScrolled(threshold = 8) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > threshold);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [threshold]);
  return scrolled;
}

function ToolMenuLink({ tool, onNavigate }: { tool: Tool; onNavigate: () => void }) {
  return (
    <Link
      href={`/tools/${tool.slug}`}
      onClick={onNavigate}
      className="group flex items-center gap-3 rounded-md px-2.5 py-2 hover:bg-sunken focus-visible:bg-sunken"
    >
      <ToolGlyph slug={tool.slug} category={tool.category} size="sm" />
      <span className="min-w-0 flex-1 text-sm font-medium text-ink">{tool.name}</span>
      {tool.status === 'coming_soon' && <Badge tone="soon">Soon</Badge>}
      {tool.status === 'unavailable' && <Badge tone="soon">Unavailable</Badge>}
      {tool.status === 'available' && tool.minPlan === 'premium' && (
        <Badge tone="premium">Premium</Badge>
      )}
    </Link>
  );
}

function filterTools(tools: Tool[], query: string) {
  return query.trim() ? searchTools(tools, query) : tools;
}

/** Opens the command palette; shows the shortcut for this platform once it is known. */
function SearchButton({ onOpen, compact = false }: { onOpen: () => void; compact?: boolean }) {
  const [mac, setMac] = useState<boolean | null>(null);
  useEffect(() => {
    // The platform is only known in the browser.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMac(/Mac|iPhone|iPad/.test(navigator.platform));
  }, []);
  if (compact) {
    return (
      <button
        type="button"
        aria-label="Search tools"
        aria-keyshortcuts="Control+K Meta+K"
        onClick={onOpen}
        className="grid size-11 place-items-center rounded-md text-ink hover:bg-sunken"
      >
        <Search aria-hidden="true" size={20} />
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-keyshortcuts="Control+K Meta+K"
      className="inline-flex h-10 items-center gap-2 rounded-md bg-sunken/70 pr-2 pl-3 text-sm text-ink-muted ring-1 ring-line transition-colors hover:text-ink hover:ring-line-strong"
    >
      <Search aria-hidden="true" size={16} />
      Search
      {mac !== null && (
        <kbd className="ml-3 rounded-sm bg-surface px-1.5 py-0.5 font-sans text-xs text-ink-subtle ring-1 ring-line dark:bg-raised">
          {mac ? '⌘K' : 'Ctrl K'}
        </kbd>
      )}
    </button>
  );
}

function AllToolsPanel({
  catalogue,
  onNavigate,
  autoFocus,
}: {
  catalogue: Catalogue;
  onNavigate: () => void;
  autoFocus: boolean;
}) {
  const [query, setQuery] = useState('');
  const visible = useMemo(() => filterTools(catalogue.tools, query), [catalogue.tools, query]);
  const groups = catalogue.categories
    .map((category) => ({
      category,
      tools: visible.filter((tool) => tool.category === category.key),
    }))
    .filter((group) => group.tools.length > 0);

  return (
    <div>
      <label className="relative block">
        <span className="sr-only">Search tools</span>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-ink-subtle"
        />
        <input
          type="search"
          autoFocus={autoFocus}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={`Search ${catalogue.tools.length} tools`}
          className="h-12 w-full rounded-sm border border-line-strong bg-surface pr-4 pl-11 text-base text-ink placeholder:text-ink-subtle focus:border-action focus:ring-4 focus:ring-primary-200 focus:outline-none dark:bg-sunken dark:focus:ring-primary-500/20"
        />
      </label>
      {groups.length === 0 ? (
        <p className="mt-6 text-ink-muted" role="status">
          No tools match “{query}”.
        </p>
      ) : (
        <div className="mt-5 grid gap-x-6 gap-y-5 sm:grid-cols-2 xl:grid-cols-4">
          {groups.map(({ category, tools }) => (
            <section key={category.key} aria-labelledby={`menu-${category.key}`}>
              <h3 id={`menu-${category.key}`} className="px-2.5 type-overline text-ink-subtle">
                {category.label}
              </h3>
              <ul className="mt-2 space-y-0.5">
                {tools.map((tool) => (
                  <li key={tool.slug}>
                    <ToolMenuLink tool={tool} onNavigate={onNavigate} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function AccountArea({ compact = false }: { compact?: boolean }) {
  const { user, loading, signOut } = useSession();
  if (loading) return <div className="h-10 w-32" aria-hidden="true" />;
  if (!user) {
    return (
      <div className={cn('flex items-center gap-2', compact && 'flex-col items-stretch')}>
        <ButtonLink href="/login" variant="ghost" size="sm">
          Log in
        </ButtonLink>
        <ButtonLink href="/register" variant="secondary" size="sm">
          Sign up
        </ButtonLink>
      </div>
    );
  }
  if (!compact) return <AccountMenu user={user} onSignOut={signOut} />;
  // Mobile sheet: the same choices as plain links.
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <Avatar user={user} />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-ink">
            {user.name ?? user.email}
          </span>
          <span className="block truncate type-caption text-ink-subtle">
            {user.plan === 'premium' ? 'Premium' : 'Free'} plan
          </span>
        </span>
      </div>
      <nav aria-label="Account" className="grid gap-1">
        <Link href="/dashboard" className={SHEET_LINK}>
          <LayoutDashboard aria-hidden="true" size={18} /> Dashboard
        </Link>
        <Link href="/account" className={SHEET_LINK}>
          <UserRound aria-hidden="true" size={18} /> Account settings
        </Link>
        <button type="button" onClick={() => void signOut()} className={SHEET_LINK}>
          <LogOut aria-hidden="true" size={18} /> Sign out
        </button>
      </nav>
    </div>
  );
}

const SHEET_LINK =
  'flex min-h-11 w-full items-center gap-3 rounded-md px-3 text-left text-base font-medium text-ink hover:bg-sunken';

export function Header({ catalogue }: { catalogue: Catalogue }) {
  const scrolled = useScrolled();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const openPalette = useCallback(() => {
    setMenuOpen(false);
    setSheetOpen(false);
    setPaletteOpen(true);
  }, []);
  useCommandPaletteShortcut(openPalette);
  const menuRoot = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const topTools = catalogue.tools.filter((tool) => tool.status === 'available').slice(0, 4);

  // Close menus after navigation (adjusting state during render, not in an effect).
  const [shownPath, setShownPath] = useState(pathname);
  if (pathname !== shownPath) {
    setShownPath(pathname);
    setMenuOpen(false);
    setSheetOpen(false);
  }

  useEffect(() => {
    if (!menuOpen) return;
    const onPointer = (event: PointerEvent) => {
      if (!menuRoot.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  useEffect(() => {
    document.body.style.overflow = sheetOpen ? 'hidden' : '';
    if (!sheetOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setSheetOpen(false);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [sheetOpen]);

  return (
    <header
      ref={menuRoot}
      className={cn(
        'sticky top-0 z-40 transition-[height,background-color,box-shadow] duration-200 ease-standard',
        scrolled ? 'glass shadow-[0_1px_0_var(--border-subtle)]' : 'bg-transparent'
      )}
    >
      <div
        className={cn(
          'mx-auto flex max-w-[1280px] items-center gap-6 px-4 transition-[height] duration-200 md:px-8 xl:px-12',
          scrolled ? 'h-16' : 'h-15 md:h-18'
        )}
      >
        <Link href="/" aria-label="OmniConvert home" className="shrink-0 rounded-md">
          <Logo />
        </Link>

        <nav aria-label="Main" className="hidden flex-1 items-center gap-1 lg:flex">
          {topTools.map((tool, index) => (
            <Link
              key={tool.slug}
              href={`/tools/${tool.slug}`}
              aria-current={pathname === `/tools/${tool.slug}` ? 'page' : undefined}
              // The fourth link waits for 1280 px, so "Log in" and "Sign up" fit at 1024 px.
              className={`${index > 2 ? 'hidden xl:inline-flex' : ''} rounded-md px-3 py-2 text-[15px] font-medium whitespace-nowrap text-ink-muted transition-colors hover:bg-sunken hover:text-ink aria-[current=page]:text-ink`}
            >
              {tool.name}
            </Link>
          ))}
          <button
            ref={trigger}
            type="button"
            aria-expanded={menuOpen}
            aria-controls="all-tools-menu"
            onClick={() => setMenuOpen((value) => !value)}
            className="inline-flex items-center gap-1 rounded-md px-3 py-2 text-[15px] font-medium whitespace-nowrap text-ink-muted transition-colors hover:bg-sunken hover:text-ink aria-expanded:text-ink"
          >
            All tools
            <ChevronDown
              aria-hidden="true"
              size={16}
              className={cn('transition-transform duration-200', menuOpen && 'rotate-180')}
            />
          </button>
        </nav>

        <div className="ml-auto hidden items-center gap-2 lg:flex">
          <span className="xl:hidden">
            <SearchButton onOpen={openPalette} compact />
          </span>
          <span className="hidden xl:inline-flex">
            <SearchButton onOpen={openPalette} />
          </span>
          <ThemeToggle />
          <AccountArea />
        </div>

        <div className="ml-auto flex items-center gap-1 lg:hidden">
          <SearchButton onOpen={openPalette} compact />
          <ThemeToggle />
          <button
            type="button"
            aria-label="Open menu"
            aria-expanded={sheetOpen}
            aria-controls="mobile-menu"
            onClick={() => setSheetOpen(true)}
            className="grid size-11 place-items-center rounded-md text-ink hover:bg-sunken"
          >
            <Menu aria-hidden="true" size={22} />
          </button>
        </div>
      </div>

      {menuOpen && (
        <div
          id="all-tools-menu"
          className="absolute inset-x-0 top-full hidden border-t border-line bg-surface shadow-e3 animate-toast lg:block dark:bg-raised"
        >
          <div className="mx-auto max-h-[calc(100vh-96px)] max-w-[1280px] overflow-y-auto px-12 py-8">
            <AllToolsPanel catalogue={catalogue} onNavigate={() => setMenuOpen(false)} autoFocus />
          </div>
        </div>
      )}

      {sheetOpen && (
        <div
          id="mobile-menu"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
          className="fixed inset-0 z-50 flex flex-col bg-canvas lg:hidden"
        >
          <div className="flex h-15 items-center justify-between px-4">
            <Logo />
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setSheetOpen(false)}
              autoFocus
              className="grid size-11 place-items-center rounded-md text-ink hover:bg-sunken"
            >
              <X aria-hidden="true" size={22} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-4 pb-6">
            <AllToolsPanel
              catalogue={catalogue}
              onNavigate={() => setSheetOpen(false)}
              autoFocus={false}
            />
          </div>
          <div className="border-t border-line p-4">
            <AccountArea compact />
          </div>
        </div>
      )}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        catalogue={catalogue}
      />
    </header>
  );
}
