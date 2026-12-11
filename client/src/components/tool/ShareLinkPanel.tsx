'use client';
/**
 * Share link on the Result screen (SRS FR-SHR-01…04, OC-UXD-001 §7.5 "Share"). Signed-in users
 * make a private link that works until the files are deleted; copying confirms in words, and
 * "Stop sharing" ends it at once. Guests see why they can't, with a way to sign in.
 */
import Link from 'next/link';
import { useId, useState } from 'react';
import { Check, Copy, Link2, Link2Off } from 'lucide-react';
import type { ShareLink, Task } from '@/lib/types';
import { ApiError, api } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { useSession } from '@/components/layout/SessionProvider';

export function ShareLinkPanel({ task }: { task: Task }) {
  const { user } = useSession();
  const id = useId();
  const [share, setShare] = useState<ShareLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!user) {
    return (
      <p className="mt-6 text-sm text-ink-muted">
        <Link
          href={`/login?next=${encodeURIComponent(`/tools/${task.tool}`)}`}
          className="font-semibold text-link hover:underline"
        >
          Log in
        </Link>{' '}
        to share a download link instead of the file.
      </p>
    );
  }

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const { share: created } = await api.shareTask(task.id);
      setShare(created);
      setCopied(false);
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!share) return;
    try {
      await navigator.clipboard.writeText(share.url);
      setCopied(true);
    } catch {
      // Clipboard blocked: select the text so Ctrl/⌘+C works.
      document.getElementById(`${id}-url`)?.focus();
      (document.getElementById(`${id}-url`) as HTMLInputElement | null)?.select();
    }
  }

  async function stop() {
    setBusy(true);
    try {
      await api.stopSharing(task.id);
      setShare(null);
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto mt-8 max-w-md text-left">
      {!share ? (
        <div className="flex flex-col items-center gap-2">
          <Button
            variant="secondary"
            icon={<Link2 aria-hidden="true" />}
            loading={busy}
            loadingText="Creating link…"
            onClick={create}
          >
            Create share link
          </Button>
          <p className="text-center type-caption text-ink-subtle">
            Anyone with the link can download the result until it is deleted.
          </p>
        </div>
      ) : (
        <div className="rounded-lg bg-sunken p-4 ring-1 ring-line">
          <label htmlFor={`${id}-url`} className="type-label text-ink">
            Share link
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id={`${id}-url`}
              readOnly
              value={share.url}
              onFocus={(event) => event.target.select()}
              className="h-11 min-w-0 flex-1 rounded-md bg-surface px-3 font-mono text-sm text-ink ring-1 ring-line-strong outline-none focus-visible:ring-2 focus-visible:ring-action dark:bg-raised"
            />
            <Button
              icon={copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              onClick={copy}
            >
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <p className="type-caption text-ink-subtle" role="status">
              {copied ? 'Link copied to the clipboard.' : 'Works until the files are deleted.'}
            </p>
            <Button
              variant="dangerGhost"
              size="sm"
              icon={<Link2Off aria-hidden="true" />}
              loading={busy}
              loadingText="Stopping…"
              onClick={stop}
            >
              Stop sharing
            </Button>
          </div>
        </div>
      )}
      {error && (
        <p className="mt-2 text-center text-sm text-danger-fg" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
