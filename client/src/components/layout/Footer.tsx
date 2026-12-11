/** Footer — OC-UXD-001 §5.6: link columns and the trust badges. */
import Link from 'next/link';
import { Ban, Clock, ShieldCheck } from 'lucide-react';
import type { Catalogue } from '@/lib/types';
import { Logo } from '@/components/ui/Logo';

const TRUST = [
  { Icon: Clock, text: 'Files deleted after 2 hours' },
  { Icon: Ban, text: 'No ads, ever' },
  { Icon: ShieldCheck, text: 'Encrypted in transit and at rest' },
];

export function Footer({ catalogue }: { catalogue: Catalogue }) {
  const available = catalogue.tools.filter((tool) => tool.status === 'available');
  return (
    <footer className="mt-24 border-t border-line bg-surface dark:bg-sunken">
      <div className="mx-auto grid max-w-[1280px] gap-10 px-4 py-14 md:grid-cols-[1.4fr_1fr_1fr] md:px-8 xl:px-12">
        <div>
          <Logo />
          <p className="mt-4 max-w-sm text-ink-muted">
            Premium PDF tools for everyone. Private by design — no ads, no tracking, and every file
            is deleted automatically.
          </p>
          <ul className="mt-6 space-y-2.5">
            {TRUST.map(({ Icon, text }) => (
              <li key={text} className="flex items-center gap-2.5 text-sm text-ink-muted">
                <Icon aria-hidden="true" size={16} className="text-success-fg" />
                {text}
              </li>
            ))}
          </ul>
        </div>
        <nav aria-labelledby="footer-tools">
          <h2 id="footer-tools" className="type-overline text-ink-subtle">
            Tools
          </h2>
          <ul className="mt-4 space-y-2.5">
            {available.map((tool) => (
              <li key={tool.slug}>
                <Link href={`/tools/${tool.slug}`} className="text-ink-muted hover:text-ink">
                  {tool.name}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/#tools" className="text-ink-muted hover:text-ink">
                All {catalogue.tools.length} tools
              </Link>
            </li>
          </ul>
        </nav>
        <nav aria-labelledby="footer-account">
          <h2 id="footer-account" className="type-overline text-ink-subtle">
            Account
          </h2>
          <ul className="mt-4 space-y-2.5">
            <li>
              <Link href="/register" className="text-ink-muted hover:text-ink">
                Create a free account
              </Link>
            </li>
            <li>
              <Link href="/login" className="text-ink-muted hover:text-ink">
                Log in
              </Link>
            </li>
            <li>
              <Link href="/pricing" className="text-ink-muted hover:text-ink">
                Pricing
              </Link>
            </li>
            <li>
              <Link href="/security" className="text-ink-muted hover:text-ink">
                Security & privacy
              </Link>
            </li>
          </ul>
        </nav>
      </div>
      <div className="border-t border-line">
        <p className="mx-auto max-w-[1280px] px-4 py-6 text-sm text-ink-subtle md:px-8 xl:px-12">
          © 2026 OmniConvert. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
