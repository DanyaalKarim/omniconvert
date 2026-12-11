import type { MetadataRoute } from 'next';
import { getCatalogue } from '@/lib/catalogue';
import { absoluteUrl } from '@/lib/site';

const POPULAR = ['merge-pdf', 'word-to-pdf', 'compress-pdf', 'pdf-to-word', 'split-pdf'];

/** sitemap.xml: the home page, every available tool and the public information pages. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const catalogue = await getCatalogue();
  const tools = catalogue.tools
    .filter((tool) => tool.status === 'available')
    .map((tool) => ({
      url: absoluteUrl(`/tools/${tool.slug}`),
      changeFrequency: 'monthly' as const,
      priority: POPULAR.includes(tool.slug) ? 0.9 : 0.8,
    }));
  return [
    { url: absoluteUrl('/'), changeFrequency: 'weekly', priority: 1 },
    ...tools,
    { url: absoluteUrl('/pricing'), changeFrequency: 'monthly', priority: 0.6 },
    { url: absoluteUrl('/security'), changeFrequency: 'yearly', priority: 0.5 },
  ];
}
