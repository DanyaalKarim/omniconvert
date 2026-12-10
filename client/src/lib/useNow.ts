'use client';
import { useCallback, useSyncExternalStore } from 'react';

/**
 * The current time, refreshed every `intervalMs` (for countdowns such as "deleted in 1 h 40 min").
 * Returns null while rendering on the server and during hydration: "now" can't be baked into
 * prerendered HTML (Next.js instant navigations), so callers show a stable placeholder first.
 * The value is rounded down to the interval so repeated reads within one tick are identical.
 */
export function useNow(intervalMs: number): number | null {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const timer = setInterval(onChange, intervalMs);
      return () => clearInterval(timer);
    },
    [intervalMs]
  );
  const read = useCallback(() => Math.floor(Date.now() / intervalMs) * intervalMs, [intervalMs]);
  return useSyncExternalStore(subscribe, read, () => null);
}
