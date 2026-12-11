'use client';
/**
 * Starts Premium checkout or opens the billing portal (SRS FR-PLN-04, 06). Both are the
 * provider's own hosted pages, so the browser leaves OmniConvert; card details never touch it.
 */
import { useEffect, useState } from 'react';
import type { BillingInterval } from '@/lib/types';
import { ApiError, api } from '@/lib/api';

export function useBillingAvailable() {
  const [available, setAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    api
      .billingPlans()
      .then((plans) => active && setAvailable(plans.billingAvailable))
      .catch(() => active && setAvailable(false));
    return () => {
      active = false;
    };
  }, []);
  return available;
}

export function useUpgrade() {
  const [pending, setPending] = useState<BillingInterval | 'portal' | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function go(action: () => Promise<{ url: string }>, key: BillingInterval | 'portal') {
    setPending(key);
    setError(null);
    try {
      const { url } = await action();
      window.location.assign(url);
    } catch (err) {
      setError((err as ApiError).message);
      setPending(null);
    }
  }

  return {
    pending,
    error,
    checkout: (interval: BillingInterval) => go(() => api.checkout(interval), interval),
    portal: () => go(() => api.billingPortal(), 'portal'),
  };
}
