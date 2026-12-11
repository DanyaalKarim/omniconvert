/**
 * Public site identity for search engines and link previews (SEO).
 * NEXT_PUBLIC_SITE_URL is the website's public https address, e.g. https://omniconvert.onrender.com.
 */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(
  /\/+$/,
  ''
);
export const SITE_NAME = 'OmniConvert';
export const SITE_TAGLINE = 'Every PDF tool you need, beautifully simple';
export const SITE_DESCRIPTION =
  'Merge, split, compress and convert PDFs, Word, Excel, PowerPoint and images in seconds. Free, private, no sign-up — every file is deleted automatically after 2 hours.';

export const absoluteUrl = (path = '/') => `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`;
