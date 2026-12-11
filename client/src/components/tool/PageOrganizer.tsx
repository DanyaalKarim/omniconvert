'use client';
/**
 * Organize PDF (T09): every page as a thumbnail. Pages can be moved, turned, copied and
 * removed with visible buttons (keyboard and touch friendly), and the order is what is saved.
 */
import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Copy, RotateCw, Trash2, Undo2 } from 'lucide-react';
import { openPdf, renderPdfPage } from '@/lib/pdfPreview';
import { Button } from '@/components/ui/Button';

export type PageEntry = { source: number; rotate: 0 | 90 | 180 | 270 };

const THUMB = 132;

export function PageOrganizer({
  file,
  value,
  onChange,
}: {
  file: File;
  value: PageEntry[] | undefined;
  onChange: (value: PageEntry[]) => void;
}) {
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [total, setTotal] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    let cancelled = false;
    const urls: string[] = [];
    let close = () => {};
    void openPdf(file)
      .then(async ({ doc, close: closeDoc }) => {
        close = closeDoc;
        if (cancelled) return close();
        setTotal(doc.numPages);
        if (!value)
          onChange(Array.from({ length: doc.numPages }, (_, i) => ({ source: i + 1, rotate: 0 })));
        for (let number = 1; number <= Math.min(doc.numPages, 300); number += 1) {
          const result = await renderPdfPage(doc, number, THUMB);
          if (cancelled) {
            if (result) URL.revokeObjectURL(result.url);
            return;
          }
          if (result) {
            urls.push(result.url);
            setThumbs((current) => ({ ...current, [number]: result.url }));
          }
        }
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      close();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
    // The page list is set once from the file; later changes come from the user.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const pages = value ?? [];
  const say = (message: string) => setAnnouncement(message);

  function move(index: number, to: number) {
    const next = [...pages];
    const [entry] = next.splice(index, 1);
    next.splice(to, 0, entry);
    onChange(next);
    say(`Page ${entry.source} moved to position ${to + 1} of ${next.length}.`);
    requestAnimationFrame(() =>
      document.getElementById(`page-${to}-${to < index ? 'left' : 'right'}`)?.focus()
    );
  }

  if (failed) {
    return (
      <p className="rounded-lg bg-sunken p-4 text-sm text-ink-muted" role="status">
        This PDF can’t be shown here (it may be password-protected or damaged).
      </p>
    );
  }

  return (
    <section
      aria-labelledby="organizer-heading"
      className="rounded-xl bg-surface p-5 shadow-e1 ring-1 ring-line dark:bg-raised"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="organizer-heading" className="type-h4 text-ink">
            Arrange the pages
          </h3>
          <p className="mt-1 text-sm text-ink-muted">
            {pages.length} of {total ?? '…'} pages kept. Move, turn, copy or remove any page.
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          icon={<Undo2 aria-hidden="true" />}
          disabled={!total}
          onClick={() => {
            onChange(Array.from({ length: total ?? 0 }, (_, i) => ({ source: i + 1, rotate: 0 })));
            say('Original page order restored.');
          }}
        >
          Reset
        </Button>
      </div>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <ol className="mt-5 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
        {pages.map((entry, index) => (
          <li
            key={`${entry.source}-${index}`}
            className="rounded-lg bg-sunken/60 p-2 ring-1 ring-line dark:bg-sunken/40"
          >
            <div className="grid aspect-[3/4] place-items-center overflow-hidden rounded-md bg-white">
              {thumbs[entry.source] ? (
                // eslint-disable-next-line @next/next/no-img-element -- a local object URL
                <img
                  src={thumbs[entry.source]}
                  alt={`Page ${entry.source}`}
                  className="max-h-full max-w-full shadow-e1 transition-transform duration-200 motion-reduce:transition-none"
                  style={{ transform: `rotate(${entry.rotate}deg)` }}
                />
              ) : (
                <span className="text-xs text-ink-subtle">Page {entry.source}</span>
              )}
            </div>
            <p className="mt-2 text-center text-xs font-medium text-ink-muted tabular">
              {index + 1}. Page {entry.source}
              {entry.rotate ? ` · ${entry.rotate}°` : ''}
            </p>
            <div className="mt-1 grid grid-cols-5 gap-0.5">
              {[
                {
                  id: 'left',
                  label: 'Move earlier',
                  icon: ArrowLeft,
                  disabled: index === 0,
                  run: () => move(index, index - 1),
                },
                {
                  id: 'right',
                  label: 'Move later',
                  icon: ArrowRight,
                  disabled: index === pages.length - 1,
                  run: () => move(index, index + 1),
                },
                {
                  id: 'turn',
                  label: 'Turn right',
                  icon: RotateCw,
                  disabled: false,
                  run: () => {
                    const rotate = ((entry.rotate + 90) % 360) as PageEntry['rotate'];
                    onChange(pages.map((p, i) => (i === index ? { ...p, rotate } : p)));
                    say(`Page ${entry.source} turned to ${rotate} degrees.`);
                  },
                },
                {
                  id: 'copy',
                  label: 'Copy page',
                  icon: Copy,
                  disabled: false,
                  run: () => {
                    const next = [...pages];
                    next.splice(index + 1, 0, { ...entry });
                    onChange(next);
                    say(`Page ${entry.source} copied.`);
                  },
                },
                {
                  id: 'remove',
                  label: 'Remove page',
                  icon: Trash2,
                  disabled: pages.length === 1,
                  run: () => {
                    onChange(pages.filter((_, i) => i !== index));
                    say(`Page ${entry.source} removed. ${pages.length - 1} pages left.`);
                  },
                },
              ].map(({ id, label, icon: Icon, disabled, run }) => (
                <button
                  key={id}
                  id={`page-${index}-${id}`}
                  type="button"
                  aria-label={`${label}: position ${index + 1}, page ${entry.source}`}
                  title={label}
                  disabled={disabled}
                  onClick={run}
                  className="grid h-9 place-items-center rounded-sm text-ink-muted hover:bg-surface hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-35 pointer-coarse:h-11 dark:hover:bg-raised"
                >
                  <Icon aria-hidden="true" size={16} />
                </button>
              ))}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
