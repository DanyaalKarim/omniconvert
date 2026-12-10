/** Landing page — OC-UXD-001 §7.1. */
import { ArrowDown, Ban, Clock, Sparkles } from 'lucide-react';
import { getCatalogue } from '@/lib/catalogue';
import { ButtonLink } from '@/components/ui/Button';
import { PageStack } from '@/components/home/PageStack';
import { HeroSearch, ToolSearchProvider } from '@/components/home/ToolSearch';
import { ToolExplorer } from '@/components/home/ToolExplorer';
import { HowItWorks, PremiumBand, PrivacySection } from '@/components/home/Sections';

const TRUST = [
  { Icon: Clock, text: 'Files deleted after 2 h' },
  { Icon: Ban, text: 'No ads' },
  { Icon: Sparkles, text: 'Free to start' },
];

export default async function HomePage() {
  const catalogue = await getCatalogue();
  return (
    <ToolSearchProvider>
      <section className="aurora grain -mt-15 pt-15 md:-mt-18 md:pt-18">
        <div className="relative mx-auto grid max-w-[1280px] items-center gap-12 px-4 pt-12 pb-16 md:px-8 md:pt-20 md:pb-24 lg:grid-cols-[1.15fr_1fr] xl:px-12">
          <div className="animate-rise">
            <p className="type-overline text-link">Premium document tools</p>
            <h1 className="mt-4 type-display-xl text-ink">
              Every PDF tool you need.{' '}
              <span className="bg-gradient-to-r from-primary-600 via-primary-500 to-[#8b5cf6] bg-clip-text text-transparent dark:from-primary-300 dark:via-primary-400 dark:to-[#b49cff]">
                Beautifully simple.
              </span>
            </h1>
            <p className="mt-5 max-w-xl type-body-lg text-ink-muted">
              Merge, convert and organise PDFs in seconds — no sign-up, no ads, and nothing kept
              longer than it needs to be.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <ButtonLink
                href="#tools"
                variant="hero"
                size="xl"
                iconRight={<ArrowDown aria-hidden="true" />}
              >
                Choose a tool
              </ButtonLink>
              <HeroSearch toolCount={catalogue.tools.length} />
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2" aria-label="Our promises">
              {TRUST.map(({ Icon, text }) => (
                <li
                  key={text}
                  className="flex items-center gap-2 text-sm font-medium text-ink-muted"
                >
                  <Icon aria-hidden="true" size={16} className="text-success-fg" />
                  {text}
                </li>
              ))}
            </ul>
          </div>
          <div className="hidden lg:block">
            <PageStack />
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1280px] space-y-20 px-4 pt-4 md:space-y-24 md:px-8 xl:px-12">
        <ToolExplorer catalogue={catalogue} />
        <HowItWorks />
        <PrivacySection />
        <PremiumBand />
      </div>
    </ToolSearchProvider>
  );
}
