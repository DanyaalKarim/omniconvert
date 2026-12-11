import { OG_SIZE, cardImage } from '@/lib/brandImage';
import { SITE_TAGLINE } from '@/lib/site';

export const alt = 'OmniConvert — every PDF tool you need, beautifully simple';
export const size = OG_SIZE;
export const contentType = 'image/png';

export default function Image() {
  return cardImage({
    title: SITE_TAGLINE,
    subtitle: 'Merge, compress and convert PDF, Word, Excel, PowerPoint and images in seconds.',
  });
}
