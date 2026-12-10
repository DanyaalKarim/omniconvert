/** Wordmark: faceted "O" mark + "OmniConvert" in Jakarta 700 (OC-UXD-001 §5.6). */
export function LogoMark({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="oc-mark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8571FA" />
          <stop offset="0.55" stopColor="#5737DB" />
          <stop offset="1" stopColor="#261866" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#oc-mark)" />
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

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark />
      <span className="font-display text-[19px] font-bold tracking-[-0.02em] text-ink">
        Omni<span className="text-link">Convert</span>
      </span>
    </span>
  );
}
