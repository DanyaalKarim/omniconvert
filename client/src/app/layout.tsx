import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import { Header } from '@/components/layout/Header';
import { Footer } from '@/components/layout/Footer';
import { THEME_SCRIPT, ThemeProvider } from '@/components/layout/ThemeProvider';
import { SessionProvider } from '@/components/layout/SessionProvider';
import { ToastProvider } from '@/components/ui/Toast';
import { ErrorTracking } from '@/components/layout/ErrorTracking';
import { getCatalogue } from '@/lib/catalogue';
import { SITE_DESCRIPTION, SITE_NAME, SITE_TAGLINE, SITE_URL, absoluteUrl } from '@/lib/site';
import { JsonLd } from '@/components/seo/JsonLd';
import './globals.css';

// OC-UXD-001 §4.2.1: Plus Jakarta Sans for display, Inter for UI (tabular numerals), JetBrains Mono.
const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const mono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400'],
  variable: '--font-jetbrains',
  display: 'swap',
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME} — ${SITE_TAGLINE}`,
    template: '%s · OmniConvert',
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    'PDF tools',
    'merge PDF',
    'compress PDF',
    'Word to PDF',
    'PDF to Word',
    'convert PDF online',
    'free PDF converter',
  ],
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    siteName: SITE_NAME,
    locale: 'en_US',
    url: '/',
    title: `${SITE_NAME} — ${SITE_TAGLINE}`,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: 'summary_large_image',
    title: `${SITE_NAME} — ${SITE_TAGLINE}`,
    description: SITE_DESCRIPTION,
  },
  robots: { index: true, follow: true, googleBot: { 'max-image-preview': 'large' } },
  formatDetection: { telephone: false, email: false, address: false },
  category: 'productivity',
};

/** Who publishes the site, and the site itself (schema.org, for search results). */
const SITE_SCHEMA = [
  {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_NAME,
    url: SITE_URL,
    logo: absoluteUrl('/icon'),
  },
  {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    url: SITE_URL,
    description: SITE_DESCRIPTION,
    inLanguage: 'en',
  },
];

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fbfbfd' },
    { media: '(prefers-color-scheme: dark)', color: '#0b0e16' },
  ],
};

export default async function RootLayout({ children }: LayoutProps<'/'>) {
  const catalogue = await getCatalogue();
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${jakarta.variable} ${inter.variable} ${mono.variable}`}
    >
      <head>
        {/* Applies the saved theme before first paint (no flash). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col">
        <JsonLd data={SITE_SCHEMA} />
        <a
          href="#main"
          className="sr-only z-[60] rounded-md bg-action px-4 py-3 font-semibold text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          Skip to main content
        </a>
        <ThemeProvider>
          <ErrorTracking />
          <SessionProvider>
            <ToastProvider>
              <Header catalogue={catalogue} />
              <main id="main" tabIndex={-1} className="flex-1 outline-none">
                {children}
              </main>
              <Footer catalogue={catalogue} />
            </ToastProvider>
          </SessionProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
