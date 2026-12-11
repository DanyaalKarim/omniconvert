import { OG_SIZE, cardImage } from '@/lib/brandImage';
import { allToolSlugs, getTool } from '@/lib/catalogue';

export const alt = 'OmniConvert tool';
export const size = OG_SIZE;
export const contentType = 'image/png';

export function generateStaticParams() {
  return allToolSlugs().map((slug) => ({ slug }));
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const tool = await getTool((await params).slug);
  return cardImage({
    title: tool ? `${tool.name}, online and free` : 'OmniConvert',
    subtitle: tool?.summary ?? 'Every PDF tool you need, beautifully simple.',
  });
}
