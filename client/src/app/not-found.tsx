import { ArrowLeft } from 'lucide-react';
import { ButtonLink } from '@/components/ui/Button';

export default function NotFound() {
  return (
    <section className="mx-auto flex max-w-xl flex-col items-center px-4 py-24 text-center">
      <p className="font-display text-7xl font-bold text-primary-200 dark:text-primary-900">404</p>
      <h1 className="mt-4 type-h1 text-ink">We can’t find that page</h1>
      <p className="mt-3 text-ink-muted">The link may be old, or the page has moved.</p>
      <ButtonLink href="/" className="mt-8" icon={<ArrowLeft aria-hidden="true" />}>
        Back to all tools
      </ButtonLink>
    </section>
  );
}
