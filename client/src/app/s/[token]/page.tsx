/**
 * Share page — SRS FR-SHR-02. Public, but private by design: never indexed, the token never
 * leaves in a Referer header (next.config.ts), and the owner is never shown.
 */
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SharedFile } from '@/components/share/SharedFile';

/**
 * Tokens are random, so none can be prerendered. One placeholder lets the build check the page
 * shell (as tool pages do); real tokens render on request, and the file loads in the browser.
 */
export function generateStaticParams() {
  return [{ token: 'link' }];
}

export const metadata: Metadata = {
  title: 'Shared file',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

function Loading() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading shared file"
      className="mx-auto h-96 w-full max-w-[560px] animate-pulse rounded-xl bg-surface ring-1 ring-line dark:bg-raised"
    />
  );
}

async function Body({ params }: Pick<PageProps<'/s/[token]'>, 'params'>) {
  const { token } = await params;
  return <SharedFile token={token} />;
}

export default function SharePage({ params }: PageProps<'/s/[token]'>) {
  return (
    <section className="aurora -mt-15 px-4 pt-15 pb-24 md:-mt-18 md:pt-18">
      <div className="pt-16 md:pt-24">
        <Suspense fallback={<Loading />}>
          <Body params={params} />
        </Suspense>
      </div>
    </section>
  );
}
