/** Hero visual (OC-UXD-001 §4.6): three document cards drifting softly; still under reduced motion. */
function Lines({ count, accent = false }: { count: number; accent?: boolean }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="h-2 rounded-full bg-neutral-200"
          style={{
            width: `${[92, 100, 84, 96, 70, 88][i % 6]}%`,
            opacity: accent && i === 0 ? 1 : 0.9,
          }}
        />
      ))}
    </div>
  );
}

function Paper({
  className,
  tilt,
  delay,
  children,
}: {
  className: string;
  tilt: string;
  delay: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`absolute rounded-[14px] bg-white p-5 shadow-e4 ring-1 ring-neutral-200/80 animate-drift ${className}`}
      style={{ '--tilt': tilt, animationDelay: delay } as React.CSSProperties}
    >
      {children}
    </div>
  );
}

export function PageStack() {
  return (
    <div aria-hidden="true" className="relative mx-auto aspect-[5/4] w-full max-w-[520px]">
      <div className="absolute inset-[8%] rounded-full bg-primary-500/20 blur-3xl dark:bg-primary-500/30" />
      <Paper className="top-[14%] left-[4%] w-[46%] p-4" tilt="-7deg" delay="0s">
        <div className="mb-3 h-16 rounded-lg bg-gradient-to-br from-primary-100 to-primary-50" />
        <Lines count={5} />
      </Paper>
      <Paper className="top-[4%] right-[6%] w-[44%]" tilt="6deg" delay="-2.5s">
        <div className="mb-3 flex items-center gap-2">
          <span className="size-6 rounded-md bg-[#fff4e8]" />
          <span className="h-2.5 w-20 rounded-full bg-neutral-300" />
        </div>
        <Lines count={6} />
      </Paper>
      <Paper className="bottom-[6%] left-[26%] w-[50%]" tilt="-1deg" delay="-5s">
        <div className="flex items-center justify-between">
          <span className="font-display text-[13px] font-bold text-neutral-900">merged.pdf</span>
          <span className="rounded-xs bg-[#e8f8f1] px-1.5 py-0.5 text-[10px] font-semibold text-[#0b7a53]">
            Ready
          </span>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="aspect-[3/4] rounded-md bg-neutral-50 p-1.5 ring-1 ring-neutral-200"
            >
              <div className="h-1.5 w-3/4 rounded-full bg-neutral-300" />
              <div className="mt-1 h-1.5 w-1/2 rounded-full bg-neutral-200" />
            </div>
          ))}
        </div>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-neutral-100">
          <div className="h-full w-full rounded-full indigo-sheen" />
        </div>
      </Paper>
    </div>
  );
}
