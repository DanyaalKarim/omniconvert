/** Pricing — SRS FR-PLN-03. Limits and prices come from the API's own plan configuration. */
import { JsonLd } from '@/components/seo/JsonLd';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PLAN_LIMITS, PREMIUM_PRICES } from '@omniconvert/server/src/config/plans';
import { PricingTable } from '@/components/billing/PricingTable';

export const metadata: Metadata = {
  title: 'Pricing',
  alternates: { canonical: '/pricing' },
  description:
    'OmniConvert is free for every tool. Premium adds bigger files, more tasks and a year of history.',
};

const FAQ = [
  [
    'Is the free plan really free?',
    'Yes. Every tool works without paying, and without an account for quick jobs.',
  ],
  [
    'Can I cancel?',
    'Any time, from Account settings → Plan. Premium stays on until the end of the period you paid for, then you go back to Free. Your account and history stay.',
  ],
  [
    'Who handles the payment?',
    'Our payment provider, on its own secure checkout page. OmniConvert never sees or stores your card details.',
  ],
  [
    'What happens to my files?',
    'The same on every plan: deleted automatically 2 hours after each task, or straight away with “Delete now”.',
  ],
] as const;

/** The questions below as a schema.org FAQ, so search results can show them. */
const FAQ_SCHEMA = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: FAQ.map(([question, answer]) => ({
    '@type': 'Question',
    name: question,
    acceptedAnswer: { '@type': 'Answer', text: answer },
  })),
};

export default function PricingPage() {
  return (
    <section className="aurora -mt-15 px-4 pt-15 pb-24 md:-mt-18 md:px-8 md:pt-18">
      <JsonLd data={FAQ_SCHEMA} />
      <div className="mx-auto max-w-[1120px] pt-16 text-center md:pt-24">
        <p className="type-overline text-ink-subtle">Pricing</p>
        <h1 className="mt-3 type-display text-ink">Simple plans. Private by default.</h1>
        <p className="mx-auto mt-4 max-w-xl text-lg text-ink-muted">
          Every tool is free. Premium is for people who convert a lot, or very large files.
        </p>
      </div>
      <div className="mt-12">
        <PricingTable prices={PREMIUM_PRICES} plans={PLAN_LIMITS} />
      </div>
      <div className="mx-auto mt-20 max-w-[760px]">
        <h2 className="type-h3 text-ink">Questions</h2>
        <dl className="mt-6 divide-y divide-line">
          {FAQ.map(([question, answer]) => (
            <div key={question} className="py-5">
              <dt className="font-semibold text-ink">{question}</dt>
              <dd className="mt-2 text-ink-muted">{answer}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-8 text-sm text-ink-subtle">
          Prices in US dollars; local taxes may be added at checkout. See{' '}
          <Link href="/security" className="font-semibold text-link hover:underline">
            Security &amp; privacy
          </Link>
          .
        </p>
      </div>
    </section>
  );
}
