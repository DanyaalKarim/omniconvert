'use client';
/**
 * Toasts — OC-UXD-001 §5.8. Bottom-right (bottom-centre on mobile), at most 3.
 * Success/info leave after 5 s, warnings after 8 s, errors stay until dismissed; timers
 * pause while the pointer or keyboard focus is on the toast (WCAG 2.2.1).
 * Polite and assertive live regions are always present, so announcements are reliable.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { cn } from '@/lib/cn';

type Tone = 'success' | 'info' | 'warning' | 'error';

export interface ToastInput {
  tone: Tone;
  title: string;
  message?: string;
  action?: { label: string; onClick: () => void };
  /** Runs when the toast leaves without its action being used (timeout, dismiss, overflow). */
  onExpire?: () => void;
}

interface ToastItem extends ToastInput {
  id: number;
}

const DURATIONS: Record<Tone, number | null> = {
  success: 5000,
  info: 5000,
  warning: 8000,
  error: null,
};
const STYLE = {
  success: { bar: 'bg-success-fill', icon: 'text-success-fg', Icon: CircleCheck },
  info: { bar: 'bg-action', icon: 'text-info-fg', Icon: Info },
  warning: { bar: 'bg-warning-fill', icon: 'text-warning-fg', Icon: TriangleAlert },
  error: { bar: 'bg-danger-fill', icon: 'text-danger-fg', Icon: CircleAlert },
} as const;

const ToastContext = createContext<{ push: (toast: ToastInput) => void } | null>(null);

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside <ToastProvider>');
  return context;
}

function ToastCard({
  toast,
  onClose,
}: {
  toast: ToastItem;
  onClose: (actionUsed: boolean) => void;
}) {
  const duration = DURATIONS[toast.tone];
  const [paused, setPaused] = useState(false);
  const remaining = useRef(duration ?? 0);
  const started = useRef(0);

  useEffect(() => {
    if (duration === null || paused) return;
    started.current = Date.now();
    const timer = setTimeout(() => onClose(false), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current -= Date.now() - started.current;
    };
  }, [duration, paused, onClose]);

  const { bar, icon, Icon } = STYLE[toast.tone];
  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="relative flex w-full gap-3 overflow-hidden rounded-md bg-surface p-4 pl-5 text-ink shadow-e4 ring-1 ring-line animate-toast dark:bg-raised"
    >
      <span aria-hidden="true" className={cn('absolute inset-y-0 left-0 w-1', bar)} />
      <Icon aria-hidden="true" className={cn('mt-0.5 size-5 shrink-0', icon)} strokeWidth={2} />
      <div className="min-w-0 flex-1">
        <p className="type-label">{toast.title}</p>
        {toast.message && <p className="mt-0.5 text-sm text-ink-muted">{toast.message}</p>}
        {toast.action && (
          <button
            type="button"
            onClick={() => {
              toast.action?.onClick();
              onClose(true);
            }}
            className="mt-2 type-label text-link underline-offset-4 hover:underline"
          >
            {toast.action.label}
          </button>
        )}
      </div>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => onClose(false)}
        className="-mt-1 -mr-1 grid size-8 shrink-0 place-items-center rounded-sm text-ink-subtle hover:bg-sunken hover:text-ink"
      >
        <X aria-hidden="true" size={16} />
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [polite, setPolite] = useState('');
  const [assertive, setAssertive] = useState('');
  const nextId = useRef(1);

  // Side effects stay outside state updaters (which React may run twice in development).
  const toastsRef = useRef<ToastItem[]>([]);
  const commit = useCallback((next: ToastItem[]) => {
    toastsRef.current = next;
    setToasts(next);
  }, []);

  const close = useCallback(
    (id: number, actionUsed: boolean) => {
      const toast = toastsRef.current.find((item) => item.id === id);
      commit(toastsRef.current.filter((item) => item.id !== id));
      if (toast && !actionUsed) toast.onExpire?.();
    },
    [commit]
  );

  const push = useCallback(
    (toast: ToastInput) => {
      const next = [...toastsRef.current, { ...toast, id: nextId.current++ }];
      // Over the limit: the oldest leaves, and anything waiting on it happens now.
      const overflow = next.splice(0, Math.max(0, next.length - 3));
      commit(next);
      for (const old of overflow) old.onExpire?.();
      const text = toast.message ? `${toast.title}. ${toast.message}` : toast.title;
      if (toast.tone === 'error') setAssertive(text);
      else setPolite(text);
    },
    [commit]
  );

  const value = useMemo(() => ({ push }), [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" role="status" className="sr-only">
        {polite}
      </div>
      <div aria-live="assertive" role="alert" className="sr-only">
        {assertive}
      </div>
      <section
        aria-label="Notifications"
        className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-center gap-2 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[400px]"
      >
        {toasts.map((toast) => (
          <div key={toast.id} className="pointer-events-auto w-full">
            <ToastCard toast={toast} onClose={(actionUsed) => close(toast.id, actionUsed)} />
          </div>
        ))}
      </section>
    </ToastContext.Provider>
  );
}
