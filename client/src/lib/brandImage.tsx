/**
 * Brand artwork drawn with next/og (no image files to keep in sync): the app icon and the
 * 1200×630 link-preview card used by Open Graph and X/Twitter.
 */
import { ImageResponse } from 'next/og';

export const OG_SIZE = { width: 1200, height: 630 };

function Mark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8571FA" />
          <stop offset="0.55" stopColor="#5737DB" />
          <stop offset="1" stopColor="#261866" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#g)" />
      <path
        d="M16 6.5 24.5 11v10L16 25.5 7.5 21V11Z"
        fill="none"
        stroke="#fff"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M16 6.5v19M7.5 11 16 16l8.5-5"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.55"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function iconImage(size: number) {
  return new ImageResponse(<Mark size={size} />, { width: size, height: size });
}

export function cardImage({ title, subtitle }: { title: string; subtitle: string }) {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '72px 80px',
        color: '#f4f2ff',
        background:
          'radial-gradient(circle at 85% 10%, #3b2a9e 0%, rgba(59,42,158,0) 45%), radial-gradient(circle at 10% 100%, #5a4310 0%, rgba(90,67,16,0) 40%), #0b0e16',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
        <Mark size={64} />
        <div style={{ display: 'flex', fontSize: 34, fontWeight: 700, letterSpacing: -1 }}>
          Omni<span style={{ color: '#a99bff' }}>Convert</span>
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
        <div style={{ fontSize: 76, fontWeight: 700, letterSpacing: -2, lineHeight: 1.05 }}>
          {title}
        </div>
        <div style={{ fontSize: 32, color: '#b9b5d6', lineHeight: 1.35, maxWidth: 960 }}>
          {subtitle}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 14, fontSize: 24, color: '#e8c66e' }}>
        <span>Free</span>
        <span style={{ color: '#5b5870' }}>·</span>
        <span>Private</span>
        <span style={{ color: '#5b5870' }}>·</span>
        <span>Deleted after 2 hours</span>
      </div>
    </div>,
    OG_SIZE
  );
}
