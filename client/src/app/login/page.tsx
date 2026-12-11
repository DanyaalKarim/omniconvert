import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthForm } from '@/components/auth/AuthForm';

export const metadata: Metadata = { title: 'Log in', robots: { index: false, follow: true } };

export default function Page() {
  return (
    <section className="aurora grain -mt-15 min-h-[calc(100dvh-160px)] px-4 pt-27 pb-20 md:-mt-18 md:pt-30">
      <Suspense>
        <AuthForm mode="login" />
      </Suspense>
    </section>
  );
}
