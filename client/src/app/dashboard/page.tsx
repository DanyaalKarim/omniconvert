/** Dashboard — OC-UXD-001 §7.8. The page shell is static; the data is the user's, so it loads in the browser. */
import type { Metadata } from 'next';
import { getCatalogue } from '@/lib/catalogue';
import { Dashboard } from '@/components/account/Dashboard';

export const metadata: Metadata = {
  title: 'Dashboard',
  robots: { index: false },
};

export default async function Page() {
  const { tools } = await getCatalogue();
  return (
    <section className="mx-auto max-w-[1280px] px-4 pt-10 pb-24 md:px-8 md:pt-14 lg:px-12">
      <Dashboard
        tools={tools.map(({ slug, name, category, status }) => ({ slug, name, category, status }))}
      />
    </section>
  );
}
