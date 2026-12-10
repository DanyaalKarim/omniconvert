'use client';
/**
 * Shared search state for the hero search field and the tool grid (OC-UXD-001 §7.1).
 * `/` or Ctrl/⌘+K focuses the search (§8.5), unless the user is typing somewhere.
 */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Search } from 'lucide-react';

const SearchContext = createContext<{ query: string; setQuery: (query: string) => void } | null>(
  null
);

export function ToolSearchProvider({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState('');
  return <SearchContext.Provider value={{ query, setQuery }}>{children}</SearchContext.Provider>;
}

export function useToolSearch() {
  const context = useContext(SearchContext);
  if (!context) throw new Error('useToolSearch must be used inside <ToolSearchProvider>');
  return context;
}

export function HeroSearch({ toolCount }: { toolCount: number }) {
  const { query, setQuery } = useToolSearch();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable;
      const shortcut =
        (event.key === 'k' && (event.metaKey || event.ctrlKey)) || (event.key === '/' && !typing);
      if (!shortcut) return;
      event.preventDefault();
      input.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        document.getElementById('tools')?.scrollIntoView({ behavior: 'smooth' });
      }}
      className="relative w-full sm:max-w-sm"
    >
      <label htmlFor="hero-search" className="sr-only">
        Search {toolCount} tools
      </label>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-ink-subtle"
      />
      <input
        ref={input}
        id="hero-search"
        type="search"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
        }}
        placeholder={`Search ${toolCount} tools…`}
        aria-describedby="hero-search-hint"
        className="h-14 w-full rounded-xl border border-line-strong bg-surface/80 pr-16 pl-12 text-base text-ink shadow-e1 backdrop-blur placeholder:text-ink-subtle focus:border-action focus:ring-4 focus:ring-primary-200 focus:outline-none dark:bg-raised/80 dark:focus:ring-primary-500/25"
      />
      <kbd
        id="hero-search-hint"
        aria-label="Shortcut: slash"
        className="pointer-events-none absolute top-1/2 right-4 hidden -translate-y-1/2 rounded-xs border border-line px-1.5 py-0.5 font-mono text-xs text-ink-subtle sm:block"
      >
        /
      </kbd>
    </form>
  );
}
