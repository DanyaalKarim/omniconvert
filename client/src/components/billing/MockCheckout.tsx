'use client';
/**
 * Test checkout used while no payment provider keys are set (BILLING_PROVIDER=mock, never in
 * production). It looks deliberately unlike a real checkout and asks for no card details.
 */
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { FlaskConical } from 'lucide-react';
import type { BillingInterval } from '@/lib/types';
import { ApiError, api } from '@/lib/api';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { useSession } from '@/components/layout/SessionProvider';

export function MockCheckout() {
  const params = useSearchParams();
  const router = useRouter();
  const { refresh } = useSession();
  const portal = params.get('action') === 'portal';
  const interval: BillingInterval = params.get('interval') === 'year' ? 'year' : 'month';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      if (portal) await api.mockCancel();
      else await api.mockComplete(interval);
      await refresh();
      router.push(`/account?tab=plan&billing=${portal ? 'cancelled' : 'upgraded'}`);
    } catch (err) {
      setError((err as ApiError).message);
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border-2 border-dashed border-warning-fill bg-surface p-8 dark:bg-raised">
      <p className="inline-flex items-center gap-2 type-overline text-warning-fg">
        <FlaskConical aria-hidden="true" size={16} /> Test mode
      </p>
      <h1 className="mt-3 type-h2 text-ink">
        {portal
          ? 'Test billing portal'
          : `Test checkout: Premium, ${interval === 'year' ? 'yearly' : 'monthly'}`}
      </h1>
      <p className="mt-3 text-ink-muted">
        No payment provider is connected, so this page stands in for it. No card is asked for and
        nothing is charged. With real keys, this step opens the provider’s secure checkout instead.
      </p>
      {error && <Callout tone="danger" role="alert" title={error} className="mt-6" />}
      <div className="mt-8 flex flex-wrap gap-3">
        <Button
          loading={busy}
          loadingText="Working…"
          onClick={confirm}
          variant={portal ? 'destructive' : 'premium'}
        >
          {portal ? 'Cancel subscription (test)' : 'Complete test payment'}
        </Button>
        <ButtonLink href="/account?tab=plan" variant="ghost">
          Go back
        </ButtonLink>
      </div>
    </div>
  );
}
