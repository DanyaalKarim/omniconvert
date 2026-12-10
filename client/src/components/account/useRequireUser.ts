'use client';
/**
 * Pages for accounts only (dashboard, account settings). A guest is sent to log in and comes
 * straight back afterwards (SRS FR-AUTH-09); the API still checks every request itself.
 */
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/components/layout/SessionProvider';

/** `enabled: false` pauses the redirect, e.g. while leaving after deleting the account. */
export function useRequireUser(returnTo: string, enabled = true) {
  const session = useSession();
  const router = useRouter();
  useEffect(() => {
    if (enabled && !session.loading && !session.user) {
      router.replace(`/login?next=${encodeURIComponent(returnTo)}`);
    }
  }, [enabled, session.loading, session.user, router, returnTo]);
  return session;
}
