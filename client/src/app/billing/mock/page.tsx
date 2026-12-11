/** Development-only stand-in for the payment provider's checkout and portal (Phase 14). */
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { MockCheckout } from '@/components/billing/MockCheckout';

export const metadata: Metadata = { title: 'Test checkout', robots: { index: false } };

export default function Page() {
  return (
    <section className="mx-auto max-w-[560px] px-4 pt-16 pb-24 md:pt-24">
      <Suspense>
        <MockCheckout />
      </Suspense>
    </section>
  );
}
