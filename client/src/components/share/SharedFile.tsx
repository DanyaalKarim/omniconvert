'use client';
/**
 * The file behind a share link (SRS FR-SHR-02): name, size, a countdown to deletion and one
 * Download button. A link that was revoked, deleted or never existed gets one honest message,
 * the same for all three, so a stranger learns nothing by guessing.
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Download, FileText, LinkIcon, ShieldCheck, Timer } from 'lucide-react';
import type { PublicShare } from '@/lib/types';
import { ApiError, api } from '@/lib/api';
import { formatBytes, formatRemaining } from '@/lib/format';
import { useNow } from '@/lib/useNow';
import { buttonClasses, ButtonLink } from '@/components/ui/Button';
import { cn } from '@/lib/cn';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; share: PublicShare }
  | { kind: 'gone' }
  | { kind: 'error'; message: string };

export function SharedFile({ token }: { token: string }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const now = useNow(30000);

  useEffect(() => {
    let active = true;
    api
      .share(token)
      .then(({ share }) => active && setState({ kind: 'ready', share }))
      .catch((err: ApiError) => {
        if (!active) return;
        setState(err.status === 404 ? { kind: 'gone' } : { kind: 'error', message: err.message });
      });
    return () => {
      active = false;
    };
  }, [token]);

  const card =
    'mx-auto w-full max-w-[560px] rounded-xl bg-surface p-8 text-center shadow-e3 ring-1 ring-line hairline-top animate-rise md:p-12 dark:bg-raised';

  if (state.kind === 'loading') {
    return (
      <div
        aria-busy="true"
        aria-label="Loading shared file"
        className="mx-auto h-96 w-full max-w-[560px] animate-pulse rounded-xl bg-surface ring-1 ring-line dark:bg-raised"
      />
    );
  }

  if (state.kind !== 'ready') {
    return (
      <div className={card}>
        <span className="mx-auto grid size-16 place-items-center rounded-full bg-sunken text-ink-muted">
          <LinkIcon aria-hidden="true" size={28} />
        </span>
        <h1 className="mt-6 type-h2 text-ink">
          {state.kind === 'gone' ? 'This link no longer works' : 'We couldn’t open this link'}
        </h1>
        <p className="mt-3 text-ink-muted">
          {state.kind === 'gone'
            ? 'Shared files are deleted automatically after 2 hours, and the owner can stop sharing at any time. Ask them for a new link.'
            : state.message}
        </p>
        <ButtonLink href="/" variant="secondary" className="mt-8">
          Go to OmniConvert
        </ButtonLink>
      </div>
    );
  }

  const { share } = state;
  const remaining = now !== null ? new Date(share.expiresAt).getTime() - now : null;
  const expired = remaining !== null && remaining <= 0;

  return (
    <div className={card}>
      <p className="type-overline text-ink-subtle">Someone shared a file with you</p>
      <div className="mx-auto mt-6 flex max-w-sm items-center gap-4 rounded-lg bg-sunken p-4 text-left ring-1 ring-line">
        <span className="grid size-12 shrink-0 place-items-center rounded-md bg-[#fdecec] text-[#c0262d] dark:bg-danger-bg dark:text-danger-fg">
          <FileText aria-hidden="true" size={24} strokeWidth={1.75} />
        </span>
        <div className="min-w-0">
          <h1 className="truncate font-semibold text-ink" title={share.file.name}>
            {share.file.name}
          </h1>
          <p className="text-sm text-ink-muted tabular">
            {share.file.pageCount
              ? `${share.file.pageCount} ${share.file.pageCount === 1 ? 'page' : 'pages'} · `
              : ''}
            {formatBytes(share.file.sizeBytes)}
          </p>
        </div>
      </div>

      {expired ? (
        <p className="mt-8 text-ink-muted" role="status">
          This file has just been deleted. Ask the sender for a new link.
        </p>
      ) : (
        <a
          href={api.shareDownloadUrl(token)}
          download={share.file.name}
          className={buttonClasses({ variant: 'hero', size: 'xl', className: 'mt-8 w-full' })}
        >
          <Download aria-hidden="true" />
          Download
        </a>
      )}

      {remaining !== null && !expired && (
        <p
          className={cn(
            'mt-5 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium tabular',
            remaining < 10 * 60000 ? 'bg-warning-bg text-warning-fg' : 'text-ink-muted'
          )}
        >
          <Timer aria-hidden="true" size={16} />
          Deleted automatically in {formatRemaining(remaining)}
        </p>
      )}

      <p className="mt-8 flex items-center justify-center gap-1.5 type-caption text-ink-subtle">
        <ShieldCheck aria-hidden="true" size={14} />
        Files on OmniConvert are private and deleted after 2 hours.{' '}
        <Link href="/security" className="font-semibold text-link hover:underline">
          How we protect files
        </Link>
      </p>
    </div>
  );
}
