/** Tool page — OC-UXD-001 §7.2 (upload state) and §7.3–7.5 via <ToolWorkspace>. */
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ArrowLeft, Bell, Download, SlidersHorizontal, Upload } from 'lucide-react';
import { allToolSlugs, getCatalogue, getTool } from '@/lib/catalogue';
import { ToolGlyph } from '@/lib/icons';
import { Badge } from '@/components/ui/Badge';
import { ButtonLink } from '@/components/ui/Button';
import { ToolCard } from '@/components/home/ToolExplorer';
import { ToolWorkspace } from '@/components/tool/ToolWorkspace';
import { JsonLd } from '@/components/seo/JsonLd';
import { SITE_NAME, SITE_URL, absoluteUrl } from '@/lib/site';
import type { Tool } from '@/lib/types';

export function generateStaticParams() {
  return allToolSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<'/tools/[slug]'>): Promise<Metadata> {
  const tool = await getTool((await params).slug);
  if (!tool) return { title: 'Tool not found', robots: { index: false } };
  const title = `${tool.name} online — free and private`;
  const description = `${tool.summary} Free, private, no sign-up — files are deleted automatically after 2 hours.`;
  const path = `/tools/${tool.slug}`;
  return {
    title,
    description,
    keywords: [tool.name, `${tool.name} online`, `${tool.name} free`, 'PDF tools'],
    alternates: { canonical: path },
    openGraph: { type: 'website', url: path, title: `${title} · ${SITE_NAME}`, description },
    twitter: { card: 'summary_large_image', title: `${title} · ${SITE_NAME}`, description },
    robots: tool.status === 'available' ? undefined : { index: false, follow: true },
  };
}

/** The tool as a free web application, and where it sits in the site (schema.org). */
function toolSchema(tool: Tool) {
  const url = absoluteUrl(`/tools/${tool.slug}`);
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: `${tool.name} — ${SITE_NAME}`,
      url,
      description: tool.summary,
      applicationCategory: 'UtilitiesApplication',
      operatingSystem: 'Any (web browser)',
      browserRequirements: 'Requires JavaScript',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      publisher: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'All tools', item: absoluteUrl('/#tools') },
        { '@type': 'ListItem', position: 2, name: tool.name, item: url },
      ],
    },
  ];
}

const RELEASE_LABEL: Record<string, string> = {
  MVP: 'at launch',
  v1: 'in the next release',
  v2: 'in a later release',
  Future: 'in the future',
};

/** Shown for a moment while an unknown slug is resolved; known tools are prerendered. */
function ToolPageSkeleton() {
  return (
    <section
      aria-busy="true"
      aria-label="Loading tool"
      className="aurora -mt-15 pt-15 md:-mt-18 md:pt-18"
    >
      <div className="mx-auto flex max-w-[1280px] flex-col items-center px-4 pt-20 pb-16">
        <div className="size-16 animate-pulse rounded-[18px] bg-sunken" />
        <div className="mt-6 h-12 w-64 animate-pulse rounded-md bg-sunken" />
        <div className="mt-4 h-5 w-80 max-w-full animate-pulse rounded-md bg-sunken" />
        <div className="mt-12 h-80 w-full max-w-[760px] animate-pulse rounded-xl bg-sunken" />
      </div>
    </section>
  );
}

export default function ToolPage({ params }: PageProps<'/tools/[slug]'>) {
  return (
    <Suspense fallback={<ToolPageSkeleton />}>
      <ToolPageBody params={params} />
    </Suspense>
  );
}

async function ToolPageBody({ params }: Pick<PageProps<'/tools/[slug]'>, 'params'>) {
  const { slug } = await params;
  const catalogue = await getCatalogue();
  const tool = catalogue.tools.find((candidate) => candidate.slug === slug);
  if (!tool) notFound();

  const available = tool.status === 'available' && tool.limits !== null;
  const sameCategory = catalogue.tools.filter(
    (other) => other.slug !== tool.slug && other.category === tool.category
  );
  const readyElsewhere = catalogue.tools.filter(
    (other) => other.slug !== tool.slug && other.status === 'available'
  );
  const related = [
    ...readyElsewhere,
    ...sameCategory.filter((other) => other.status !== 'available'),
  ]
    .filter((other, index, list) => list.findIndex((item) => item.slug === other.slug) === index)
    .slice(0, 4);

  return (
    <>
      <JsonLd data={toolSchema(tool)} />
      <section className="aurora grain -mt-15 pt-15 md:-mt-18 md:pt-18">
        <div className="relative mx-auto max-w-[1280px] px-4 pt-8 pb-12 md:px-8 md:pt-12 md:pb-16 xl:px-12">
          <Link
            href="/#tools"
            className="inline-flex items-center gap-1.5 rounded-sm text-sm font-semibold text-ink-muted hover:text-ink"
          >
            <ArrowLeft aria-hidden="true" size={16} /> All tools
          </Link>
          <div className="mx-auto mt-6 max-w-2xl text-center animate-rise">
            <ToolGlyph slug={tool.slug} category={tool.category} size="lg" />
            <h1 className="mt-5 type-display text-ink">{tool.name}</h1>
            <p className="mt-3 type-body-lg text-ink-muted">{tool.summary}</p>
            {!available && (
              <div className="mt-4 flex justify-center">
                <Badge tone="soon">
                  {tool.status === 'unavailable' ? 'Temporarily unavailable' : 'Coming soon'}
                </Badge>
              </div>
            )}
          </div>

          <div className="mt-10 md:mt-12">
            {available ? (
              <ToolWorkspace tool={tool} related={readyElsewhere.slice(0, 2)} />
            ) : (
              <div className="mx-auto max-w-[640px] rounded-xl bg-surface p-8 text-center shadow-e2 ring-1 ring-line hairline-top md:p-10 dark:bg-raised">
                <span className="mx-auto grid size-14 place-items-center rounded-full bg-primary-50 text-primary-600 dark:bg-primary-950 dark:text-primary-300">
                  <Bell aria-hidden="true" size={26} strokeWidth={1.75} />
                </span>
                {tool.status === 'unavailable' ? (
                  <>
                    <h2 className="mt-5 type-h3 text-ink">
                      {tool.name} is temporarily unavailable
                    </h2>
                    <p className="mt-2 text-ink-muted">
                      It needs our document engine (LibreOffice), which is not running on this
                      server right now. Every other tool works as usual, for example:
                    </p>
                  </>
                ) : (
                  <>
                    <h2 className="mt-5 type-h3 text-ink">We’re building {tool.name}</h2>
                    <p className="mt-2 text-ink-muted">
                      It’s planned {RELEASE_LABEL[tool.release] ?? 'soon'}
                      {tool.minPlan === 'premium' ? ' as part of Premium' : ''}. In the meantime,
                      these tools are ready to use:
                    </p>
                  </>
                )}
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  {readyElsewhere.slice(0, 3).map((other) => (
                    <ButtonLink
                      key={other.slug}
                      href={`/tools/${other.slug}`}
                      variant="secondary"
                      size="sm"
                    >
                      {other.name}
                    </ButtonLink>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1280px] space-y-16 px-4 pt-12 md:px-8 xl:px-12">
        {available && (
          <section aria-labelledby="steps-heading">
            <h2 id="steps-heading" className="type-h3 text-ink">
              How to use {tool.name}
            </h2>
            <ol className="mt-6 grid gap-5 md:grid-cols-3">
              {[
                {
                  Icon: Upload,
                  title: 'Add your files',
                  text: `Select ${tool.accepts.map((t) => t.label).join(', ')} files or drop them on the page.`,
                },
                {
                  Icon: SlidersHorizontal,
                  title: 'Arrange and choose',
                  text:
                    tool.options.length > 0
                      ? 'Adjust the options — the defaults suit most files.'
                      : 'Put the files in the order you want.',
                },
                {
                  Icon: Download,
                  title: 'Download',
                  text: 'Your PDF is ready in seconds. Everything is deleted after 2 hours.',
                },
              ].map(({ Icon, title, text }, index) => (
                <li
                  key={title}
                  className="flex gap-4 rounded-lg bg-surface p-5 ring-1 ring-line dark:bg-raised"
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-50 text-primary-600 dark:bg-primary-950 dark:text-primary-300">
                    <Icon aria-hidden="true" size={18} />
                  </span>
                  <div>
                    <p className="type-caption text-ink-subtle">Step {index + 1}</p>
                    <h3 className="font-semibold text-ink">{title}</h3>
                    <p className="mt-0.5 text-sm text-ink-muted">{text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}

        {related.length > 0 && (
          <section aria-labelledby="related-heading">
            <h2 id="related-heading" className="type-h3 text-ink">
              Related tools
            </h2>
            <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {related.map((other) => (
                <li key={other.slug} className="flex">
                  <ToolCard tool={other} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
