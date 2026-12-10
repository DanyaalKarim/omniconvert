/** Account settings — OC-UXD-001 §7.9. */
import type { Metadata } from 'next';
import { AccountSettings } from '@/components/account/AccountSettings';

export const metadata: Metadata = {
  title: 'Account settings',
  robots: { index: false },
};

export default function Page() {
  return (
    <section className="mx-auto max-w-[1120px] px-4 pt-10 pb-24 md:px-8 md:pt-14">
      <AccountSettings />
    </section>
  );
}
