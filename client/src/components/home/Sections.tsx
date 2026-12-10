/** Landing sections below the grid — OC-UXD-001 §7.1. Static, server-rendered. */
import Link from 'next/link';
import {
  ArrowRight,
  Crown,
  Eye,
  Lock,
  Timer,
  Upload,
  SlidersHorizontal,
  Download,
} from 'lucide-react';
import { ButtonLink } from '@/components/ui/Button';

const STEPS = [
  { Icon: Upload, title: 'Upload', text: 'Select files or drop them anywhere on the page.' },
  {
    Icon: SlidersHorizontal,
    title: 'Arrange & choose',
    text: 'Put files in order and pick options — sensible defaults are already set.',
  },
  {
    Icon: Download,
    title: 'Download',
    text: 'Your file is ready in seconds. Download it, then it is gone.',
  },
];

const PROMISES = [
  {
    Icon: Lock,
    title: 'Encrypted transfer',
    text: 'Files travel over TLS and are stored encrypted while we work on them.',
  },
  {
    Icon: Timer,
    title: 'Deleted after 2 hours',
    text: 'Every upload and result is removed automatically — or instantly with “Delete now”.',
  },
  {
    Icon: Eye,
    title: 'Never read or used for AI',
    text: 'Your documents are processed by machines only, never viewed, sold or used for training.',
  },
];

export function HowItWorks() {
  return (
    <section
      aria-labelledby="how-heading"
      className="rounded-xl bg-surface p-8 ring-1 ring-line md:p-12 dark:bg-raised"
    >
      <p className="type-overline text-link">How it works</p>
      <h2 id="how-heading" className="mt-2 type-h2 text-ink">
        Three steps. No account needed.
      </h2>
      <ol className="mt-8 grid gap-6 md:grid-cols-3">
        {STEPS.map(({ Icon, title, text }, index) => (
          <li key={title} className="relative flex gap-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-primary-50 text-primary-600 ring-1 ring-primary-100 dark:bg-primary-950 dark:text-primary-300 dark:ring-primary-900">
              <Icon aria-hidden="true" size={22} strokeWidth={1.75} />
            </span>
            <div>
              <p className="type-caption text-ink-subtle">Step {index + 1}</p>
              <h3 className="type-h4 text-ink">{title}</h3>
              <p className="mt-1 text-ink-muted">{text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function PrivacySection() {
  return (
    <section id="privacy" aria-labelledby="privacy-heading" className="scroll-mt-24">
      <p className="type-overline text-success-fg">Private by design</p>
      <h2 id="privacy-heading" className="mt-2 max-w-2xl type-h2 text-ink">
        Your documents stay yours. That is the whole point.
      </h2>
      <ul className="mt-8 grid gap-5 md:grid-cols-3">
        {PROMISES.map(({ Icon, title, text }) => (
          <li
            key={title}
            className="rounded-lg bg-surface p-6 shadow-e1 ring-1 ring-line hairline-top dark:bg-raised"
          >
            <Icon aria-hidden="true" className="size-6 text-success-fg" strokeWidth={1.75} />
            <h3 className="mt-4 type-h4 text-ink">{title}</h3>
            <p className="mt-1.5 text-ink-muted">{text}</p>
          </li>
        ))}
      </ul>
      <Link
        href="/security"
        className="mt-6 inline-flex items-center gap-1.5 font-semibold text-link underline-offset-4 hover:underline"
      >
        How we protect your files <ArrowRight aria-hidden="true" size={16} />
      </Link>
    </section>
  );
}

export function PremiumBand() {
  return (
    <section
      id="premium"
      aria-labelledby="premium-heading"
      className="relative overflow-hidden rounded-xl bg-neutral-950 p-8 text-white md:p-12"
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 aurora opacity-90 [--bg-canvas:#0b0e16] [--aurora-strength:0.45] [--aurora-strength-2:0.3]"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 rounded-xl ring-1 ring-gold-500/60 ring-inset"
      />
      <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
        <div className="max-w-xl">
          <p className="inline-flex items-center gap-1.5 type-overline text-gold-400">
            <Crown aria-hidden="true" size={14} /> Premium · coming soon
          </p>
          <h2 id="premium-heading" className="mt-3 type-h2">
            Bigger files, batch conversion, priority processing.
          </h2>
          <p className="mt-2 text-neutral-300">
            Up to 500 MB per file and every tool in the catalogue. Start free today — your account
            carries over.
          </p>
        </div>
        <ButtonLink href="/register" variant="premium" size="lg" className="shrink-0">
          Create a free account
        </ButtonLink>
      </div>
    </section>
  );
}
