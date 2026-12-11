'use client';
/**
 * Category chips + tool grid — OC-UXD-001 §5.3 (tool card), §5.6 (category chips), §7.1.
 * Chips are a toggle group with arrow-key navigation; tools that work today come first.
 */
import Link from 'next/link';
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import type { Catalogue, Tool } from '@/lib/types';
import { ToolGlyph } from '@/lib/icons';
import { Badge } from '@/components/ui/Badge';
import { useToolSearch } from './ToolSearch';
import { cn } from '@/lib/cn';

export function ToolCard({ tool, index = 0 }: { tool: Tool; index?: number }) {
  const soon = tool.status !== 'available';
  return (
    <Link
      href={`/tools/${tool.slug}`}
      style={{ animationDelay: `${Math.min(index, 16) * 30}ms` }}
      className={cn(
        'group relative flex min-h-44 w-full flex-col rounded-lg bg-surface p-6 shadow-e1 ring-1 ring-line transition-[transform,box-shadow] duration-150 ease-standard animate-rise hairline-top dark:bg-raised',
        'hover:-translate-y-0.5 hover:shadow-e2 motion-reduce:hover:translate-y-0',
        // 1 px gradient border that fades in on hover (§5.3)
        'before:pointer-events-none before:absolute before:inset-0 before:rounded-lg before:p-px before:opacity-0 before:transition-opacity before:duration-200 before:[background:linear-gradient(135deg,var(--color-primary-400),transparent_45%,var(--color-primary-300))] before:[mask:linear-gradient(#000_0_0)_content-box_exclude,linear-gradient(#000_0_0)] hover:before:opacity-100'
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <ToolGlyph
          slug={tool.slug}
          category={tool.category}
          className="transition-transform duration-200 group-hover:scale-106 motion-reduce:group-hover:scale-100"
        />
        {soon ? (
          <Badge tone="soon">{tool.status === 'unavailable' ? 'Unavailable' : 'Coming soon'}</Badge>
        ) : tool.minPlan === 'premium' ? (
          <Badge tone="premium">Premium</Badge>
        ) : tool.release === 'MVP' ? null : (
          <Badge tone="new">New</Badge>
        )}
      </div>
      <h3 className="mt-5 type-h4 text-ink">{tool.name}</h3>
      <p className={cn('mt-1.5 text-sm leading-5', soon ? 'text-ink-subtle' : 'text-ink-muted')}>
        {tool.summary}
      </p>
      {!soon && (
        <span
          aria-hidden="true"
          className="mt-auto inline-flex items-center gap-1 pt-4 text-sm font-semibold text-link opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100"
        >
          Open tool <ArrowRight size={16} />
        </span>
      )}
    </Link>
  );
}

export function ToolExplorer({ catalogue }: { catalogue: Catalogue }) {
  const { query, setQuery } = useToolSearch();
  const [category, setCategory] = useState('all');
  const chipRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const chips = useMemo(
    () => [
      { key: 'all', label: 'All' },
      ...catalogue.categories.filter((c) => catalogue.tools.some((t) => t.category === c.key)),
    ],
    [catalogue]
  );

  const tools = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalogue.tools
      .filter((tool) => category === 'all' || tool.category === category)
      .filter(
        (tool) =>
          !q || tool.name.toLowerCase().includes(q) || tool.summary.toLowerCase().includes(q)
      )
      .sort((a, b) => Number(b.status === 'available') - Number(a.status === 'available'));
  }, [catalogue.tools, category, query]);

  function onChipKey(event: KeyboardEvent, index: number) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    chipRefs.current[(index + step + chips.length) % chips.length]?.focus();
  }

  return (
    <section id="tools" aria-labelledby="tools-heading" className="scroll-mt-24">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="type-overline text-link">The toolkit</p>
          <h2 id="tools-heading" className="mt-2 type-h2 text-ink">
            Choose a tool
          </h2>
        </div>
        <p className="text-sm text-ink-muted" aria-live="polite">
          {tools.length === catalogue.tools.length
            ? `${catalogue.tools.filter((t) => t.status === 'available').length} ready today · ${catalogue.tools.length} planned`
            : `${tools.length} of ${catalogue.tools.length} tools shown`}
        </p>
      </div>

      <div
        role="group"
        aria-label="Filter tools by category"
        className="-mx-4 mt-6 flex gap-2 overflow-x-auto px-4 pb-2 [mask-image:linear-gradient(90deg,transparent,#000_16px,#000_calc(100%-16px),transparent)] md:mx-0 md:flex-wrap md:px-0 md:[mask-image:none]"
      >
        {chips.map((chip, index) => (
          <button
            key={chip.key}
            ref={(element) => {
              chipRefs.current[index] = element;
            }}
            type="button"
            aria-pressed={category === chip.key}
            onKeyDown={(event) => onChipKey(event, index)}
            onClick={() => setCategory(chip.key)}
            className={cn(
              'h-10 shrink-0 rounded-full px-4 text-sm font-semibold transition-colors duration-150 pointer-coarse:h-11',
              category === chip.key
                ? 'bg-action text-white shadow-e1'
                : 'bg-surface text-ink-muted ring-1 ring-line ring-inset hover:bg-sunken hover:text-ink dark:bg-raised'
            )}
          >
            {chip.label}
          </button>
        ))}
      </div>

      {tools.length === 0 ? (
        <div className="mt-10 rounded-xl border border-dashed border-line-strong p-10 text-center">
          <p className="type-h4 text-ink">No tools match “{query}”</p>
          <p className="mt-2 text-ink-muted">Try one of these instead:</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {catalogue.tools
              .filter((tool) => tool.status === 'available')
              .map((tool) => (
                <Link
                  key={tool.slug}
                  href={`/tools/${tool.slug}`}
                  className="rounded-full bg-surface px-4 py-2 text-sm font-semibold text-link ring-1 ring-line hover:bg-sunken dark:bg-raised"
                >
                  {tool.name}
                </Link>
              ))}
            <button
              type="button"
              onClick={() => setQuery('')}
              className="rounded-full px-4 py-2 text-sm font-semibold text-ink-muted hover:text-ink"
            >
              Clear search
            </button>
          </div>
        </div>
      ) : (
        <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-5 lg:grid-cols-3 xl:grid-cols-4 xl:gap-6">
          {tools.map((tool, index) => (
            <li key={tool.slug} className="flex">
              <ToolCard tool={tool} index={index} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
