'use client';
/**
 * Pricing — SRS FR-PLN-03: Free and Premium side by side, limits straight from the API's plan
 * configuration, the price for the chosen period, and the right action for who is looking
 * (visitor → create account, Free → upgrade, Premium → manage). Prices are placeholders.
 */
import { useState } from 'react';
import { Check, Crown, Minus } from 'lucide-react';
import type { BillingInterval, BillingPlans, PlanLimits } from '@/lib/types';
import { formatBytes } from '@/lib/format';
import { Badge } from '@/components/ui/Badge';
import { Button, ButtonLink } from '@/components/ui/Button';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useSession } from '@/components/layout/SessionProvider';
import { useBillingAvailable, useUpgrade } from './useUpgrade';

function rows(limits: PlanLimits): [string, string | boolean][] {
  return [
    ['File size', `Up to ${formatBytes(limits.maxFileBytes)}`],
    ['Files per task', `Up to ${limits.maxFilesPerTask}`],
    [
      'Tasks per day',
      limits.tasksPer24h >= 1000 ? 'Unlimited (fair use)' : `${limits.tasksPer24h}`,
    ],
    ['Tasks at once', `${limits.concurrentTasks}`],
    ['History', limits.historyDays >= 365 ? '1 year' : `${limits.historyDays} days`],
    ['Share links', limits.shareLinks],
    ['Priority processing', limits.concurrentTasks > 2],
  ];
}

function Feature({
  label,
  value,
  dark,
}: {
  label: string;
  value: string | boolean;
  dark?: boolean;
}) {
  const muted = dark ? 'text-neutral-400' : 'text-ink-subtle';
  return (
    <li className="flex items-start gap-3 py-2.5">
      {value === false ? (
        <Minus aria-hidden="true" size={18} className={`mt-0.5 shrink-0 ${muted}`} />
      ) : (
        <Check
          aria-hidden="true"
          size={18}
          className={`mt-0.5 shrink-0 ${dark ? 'text-gold-400' : 'text-success-fg'}`}
        />
      )}
      <span className={dark ? 'text-neutral-200' : 'text-ink'}>
        {label}
        {typeof value === 'string' && (
          <span className={`block text-sm ${muted} tabular`}>{value}</span>
        )}
        {value === false && <span className="sr-only">: not included</span>}
      </span>
    </li>
  );
}

export function PricingTable({
  prices,
  plans,
}: {
  prices: BillingPlans['prices'];
  plans: BillingPlans['plans'];
}) {
  const { user } = useSession();
  const [interval, setInterval] = useState<BillingInterval>('year');
  const available = useBillingAvailable();
  const { pending, error, checkout, portal } = useUpgrade();
  const price = prices[interval];
  const premium = user?.plan === 'premium';

  return (
    <div>
      <div className="flex justify-center">
        <SegmentedControl
          label="Billing period"
          value={interval}
          onChange={(value) => setInterval(value as BillingInterval)}
          options={[
            { value: 'month', label: 'Monthly' },
            {
              value: 'year',
              label: `Yearly · save ${Math.round((1 - prices.year.perMonth / prices.month.perMonth) * 100)}%`,
            },
          ]}
        />
      </div>

      <div className="mx-auto mt-10 grid max-w-[960px] gap-6 md:grid-cols-2">
        <section
          aria-labelledby="plan-free"
          className="flex flex-col rounded-xl bg-surface p-8 shadow-e2 ring-1 ring-line dark:bg-raised"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 id="plan-free" className="type-h3 text-ink">
              Free
            </h2>
            {user && !premium && <Badge tone="new">Your plan</Badge>}
          </div>
          <p className="mt-4 flex items-baseline gap-2">
            <span className="font-display text-5xl font-bold text-ink tabular">$0</span>
            <span className="text-ink-muted">forever</span>
          </p>
          <p className="mt-1 text-sm text-ink-muted">Every tool, no card needed.</p>
          <ul className="mt-6 flex-1 divide-y divide-line">
            {rows(plans.free).map(([label, value]) => (
              <Feature key={label} label={label} value={value} />
            ))}
          </ul>
          <div className="mt-8">
            {user ? (
              <ButtonLink href="/" variant="secondary" size="lg" className="w-full">
                Use the tools
              </ButtonLink>
            ) : (
              <ButtonLink href="/register" variant="secondary" size="lg" className="w-full">
                Create a free account
              </ButtonLink>
            )}
          </div>
        </section>

        <section
          aria-labelledby="plan-premium"
          className="relative flex flex-col rounded-xl bg-neutral-950 p-8 text-white shadow-e3 ring-1 ring-gold-500/60"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 id="plan-premium" className="flex items-center gap-2 type-h3">
              <Crown aria-hidden="true" size={22} className="text-gold-400" /> Premium
            </h2>
            {premium ? (
              <Badge tone="premium">Your plan</Badge>
            ) : (
              <Badge tone="premium">Best value</Badge>
            )}
          </div>
          <p className="mt-4 flex items-baseline gap-2">
            <span className="font-display text-5xl font-bold tabular">${price.perMonth}</span>
            <span className="text-neutral-300">/ month</span>
          </p>
          <p className="mt-1 text-sm text-neutral-400 tabular" aria-live="polite">
            {interval === 'year' ? `Billed $${price.amount} once a year` : 'Billed monthly'} ·
            cancel any time
          </p>
          <ul className="mt-6 flex-1 divide-y divide-white/10">
            {rows(plans.premium).map(([label, value]) => (
              <Feature key={label} label={label} value={value} dark />
            ))}
          </ul>
          <div className="mt-8">
            {premium ? (
              <Button
                variant="premium"
                size="lg"
                className="w-full"
                loading={pending === 'portal'}
                loadingText="Opening…"
                onClick={portal}
              >
                Manage subscription
              </Button>
            ) : !user ? (
              <ButtonLink
                href="/register?next=/pricing"
                variant="premium"
                size="lg"
                className="w-full"
              >
                Create an account to upgrade
              </ButtonLink>
            ) : (
              <Button
                variant="premium"
                size="lg"
                className="w-full"
                icon={<Crown aria-hidden="true" />}
                loading={pending === interval}
                loadingText="Opening checkout…"
                disabled={available === false}
                disabledReason={available === false ? 'Payments are not open yet' : undefined}
                onClick={() => checkout(interval)}
              >
                Upgrade to Premium
              </Button>
            )}
            {available === false && !premium && user && (
              <p className="mt-3 text-sm text-neutral-400" role="status">
                Payments open soon. Nothing is charged today.
              </p>
            )}
            {error && (
              <p className="mt-3 text-sm text-red-300" role="alert">
                {error}
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
