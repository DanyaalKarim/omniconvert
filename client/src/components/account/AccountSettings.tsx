'use client';
/**
 * Account settings — OC-UXD-001 §7.9, SRS FR-AUTH-13, FR-AUTH-14.
 * Tabs: Profile (display name) · Security (password, sign-in methods) · Appearance (System /
 * Light / Dark with previews) · Plan (upgrade, manage, renewal) · Privacy & data (what is kept,
 * and the Delete account danger zone). `?tab=plan` opens a tab directly.
 * Each section saves on its own; leaving with an unsaved name asks first (error prevention).
 * Deleting the account requires typing the account email (type-to-confirm).
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  Check,
  Crown,
  KeyRound,
  Monitor,
  Moon,
  Palette,
  ShieldCheck,
  Sun,
  TriangleAlert,
  UserRound,
} from 'lucide-react';
import type { Subscription, ThemePreference, User } from '@/lib/types';
import { TextField } from '@/components/ui/TextField';
import { useBillingAvailable, useUpgrade } from '@/components/billing/useUpgrade';
import { ApiError, api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { Badge } from '@/components/ui/Badge';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/ui/Toast';
import { useTheme } from '@/components/layout/ThemeProvider';
import { Avatar } from '@/components/layout/AccountMenu';
import { useRequireUser } from './useRequireUser';

const TABS = [
  { key: 'profile', label: 'Profile', Icon: UserRound },
  { key: 'security', label: 'Security', Icon: KeyRound },
  { key: 'appearance', label: 'Appearance', Icon: Palette },
  { key: 'plan', label: 'Plan', Icon: Crown },
  { key: 'privacy', label: 'Privacy & data', Icon: ShieldCheck },
] as const;
type TabKey = (typeof TABS)[number]['key'];

const memberSince = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });

const inputClass =
  'mt-2 block h-12 w-full rounded-md bg-surface px-4 text-base text-ink ring-1 ring-line-strong outline-none transition-shadow placeholder:text-ink-subtle focus-visible:ring-2 focus-visible:ring-action aria-invalid:ring-2 aria-invalid:ring-danger-fill dark:bg-raised';

function Panel({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl bg-surface p-6 shadow-e1 ring-1 ring-line md:p-8 dark:bg-raised">
      <h2 className="type-h3 text-ink">{title}</h2>
      <p className="mt-1 text-sm text-ink-muted">{description}</p>
      <div className="mt-6">{children}</div>
    </div>
  );
}

/* ---------- Profile ---------- */

function ProfileSection({
  user,
  onSaved,
  onDirtyChange,
}: {
  user: User;
  onSaved: (user: User) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const id = useId();
  const [name, setName] = useState(user.name ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const dirty = name.trim() !== (user.name ?? '');

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (name.trim().length > 80) {
      setError('Use 80 characters or fewer.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { user: updated } = await api.updateAccount({ name: name.trim() || null });
      onSaved(updated);
      setName(updated.name ?? '');
      setSaved(true);
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel title="Profile" description="How you appear in OmniConvert.">
      <form onSubmit={save} noValidate className="max-w-md space-y-6">
        <div className="flex items-center gap-4">
          <Avatar user={{ ...user, name: name.trim() || null }} size="lg" />
          <div className="min-w-0">
            <p className="truncate font-semibold text-ink">{name.trim() || user.email}</p>
            {user.createdAt && (
              <p className="type-caption text-ink-subtle">
                Member since {memberSince.format(new Date(user.createdAt))}
              </p>
            )}
          </div>
        </div>
        <div>
          <label htmlFor={`${id}-name`} className="type-label text-ink">
            Display name <span className="font-normal text-ink-subtle">(optional)</span>
          </label>
          <input
            id={`${id}-name`}
            value={name}
            maxLength={80}
            autoComplete="name"
            onChange={(event) => {
              setName(event.target.value);
              setSaved(false);
            }}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : `${id}-hint`}
            className={inputClass}
          />
          {error ? (
            <p id={`${id}-error`} className="mt-2 text-sm text-danger-fg" role="alert">
              {error}
            </p>
          ) : (
            <p id={`${id}-hint`} className="mt-2 type-caption text-ink-subtle">
              Used in greetings. Leave empty to use your email.
            </p>
          )}
        </div>
        <div>
          <label htmlFor={`${id}-email`} className="type-label text-ink">
            Email
          </label>
          <input
            id={`${id}-email`}
            value={user.email}
            readOnly
            aria-describedby={`${id}-email-hint`}
            className={cn(inputClass, 'bg-sunken text-ink-muted dark:bg-sunken')}
          />
          <p id={`${id}-email-hint`} className="mt-2 type-caption text-ink-subtle">
            Your sign-in email can’t be changed yet.
          </p>
        </div>
        <div className="flex items-center gap-4">
          <Button
            type="submit"
            loading={saving}
            loadingText="Saving…"
            disabled={!dirty}
            disabledReason={dirty ? undefined : 'No changes to save'}
          >
            Save changes
          </Button>
          {saved && !dirty && (
            <span
              className="inline-flex items-center gap-1.5 text-sm font-medium text-success-fg"
              role="status"
            >
              <Check aria-hidden="true" size={16} /> Saved
            </span>
          )}
        </div>
      </form>
    </Panel>
  );
}

/* ---------- Appearance ---------- */

const THEMES: { value: ThemePreference; label: string; hint: string; Icon: typeof Sun }[] = [
  { value: 'system', label: 'System', hint: 'Matches your device', Icon: Monitor },
  { value: 'light', label: 'Light', hint: 'Bright and clear', Icon: Sun },
  { value: 'dark', label: 'Dark', hint: 'Easy on the eyes', Icon: Moon },
];

/** A tiny picture of the interface in that theme. Decorative. */
function ThemePreview({ value }: { value: ThemePreference }) {
  const half = (dark: boolean) => (
    <div
      className={cn('flex h-full flex-col gap-1.5 p-2.5', dark ? 'bg-[#0b0e16]' : 'bg-[#f7f7f5]')}
    >
      <div className={cn('h-2 w-2/5 rounded-full', dark ? 'bg-[#2a3147]' : 'bg-[#dcdfe6]')} />
      <div
        className={cn(
          'flex-1 rounded-md p-1.5',
          dark ? 'bg-[#141a29] ring-1 ring-[#232a3d]' : 'bg-white ring-1 ring-[#e6e8ee]'
        )}
      >
        <div className={cn('h-1.5 w-3/4 rounded-full', dark ? 'bg-[#2a3147]' : 'bg-[#e6e8ee]')} />
        <div
          className={cn('mt-1 h-1.5 w-1/2 rounded-full', dark ? 'bg-[#2a3147]' : 'bg-[#e6e8ee]')}
        />
        <div className="mt-2 h-3 w-2/5 rounded-sm bg-[#4f46e5]" />
      </div>
    </div>
  );
  return (
    <div aria-hidden="true" className="relative h-28 overflow-hidden rounded-md ring-1 ring-line">
      {value === 'system' ? (
        <div className="grid h-full grid-cols-2">
          {half(false)}
          {half(true)}
        </div>
      ) : (
        half(value === 'dark')
      )}
    </div>
  );
}

function AppearanceSection({ onSaved }: { onSaved: (preference: ThemePreference) => void }) {
  const { preference, setPreference } = useTheme();
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const labelId = useId();

  async function choose(value: ThemePreference) {
    setPreference(value); // applies at once (immediate feedback)
    setStatus('saving');
    try {
      await api.updateAccount({ themePreference: value });
      onSaved(value);
      setStatus('saved');
    } catch {
      setStatus('error');
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = THEMES.findIndex((theme) => theme.value === preference);
    const next = (index + step + THEMES.length) % THEMES.length;
    void choose(THEMES[next].value);
    refs.current[next]?.focus();
  }

  return (
    <Panel
      title="Appearance"
      description="Choose how OmniConvert looks. Your choice is saved to your account, so it follows you to other devices."
    >
      <p id={labelId} className="sr-only">
        Theme
      </p>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        onKeyDown={onKeyDown}
        className="grid gap-4 sm:grid-cols-3"
      >
        {THEMES.map((theme, index) => {
          const selected = preference === theme.value;
          return (
            <button
              key={theme.value}
              ref={(element) => {
                refs.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => void choose(theme.value)}
              className={cn(
                'rounded-lg p-3 text-left ring-1 transition-[box-shadow,background-color] duration-150',
                selected
                  ? 'bg-primary-50/60 shadow-e2 ring-2 ring-action dark:bg-primary-950/40'
                  : 'ring-line hover:ring-line-strong'
              )}
            >
              <ThemePreview value={theme.value} />
              <span className="mt-3 flex items-center gap-2">
                <theme.Icon aria-hidden="true" size={16} className="text-ink-muted" />
                <span className="flex-1 text-sm font-semibold text-ink">{theme.label}</span>
                {selected && <Check aria-hidden="true" size={16} className="text-link" />}
              </span>
              <span className="mt-0.5 block type-caption text-ink-subtle">{theme.hint}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-4 min-h-5 text-sm" role="status">
        {status === 'saving' && <span className="text-ink-muted">Saving…</span>}
        {status === 'saved' && (
          <span className="inline-flex items-center gap-1.5 font-medium text-success-fg">
            <Check aria-hidden="true" size={16} /> Applied and saved to your account
          </span>
        )}
        {status === 'error' && (
          <span className="text-danger-fg">
            Applied on this device, but we couldn’t save it to your account. Try again later.
          </span>
        )}
      </p>
    </Panel>
  );
}

/* ---------- Security ---------- */

function SignOutEverywhere({ onDone }: { onDone: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Panel
      title="Sign out of all devices"
      description="Ends every session of this account, including this one. Use it if you signed in on a shared computer or lost a device."
    >
      <Button variant="secondary" onClick={() => setConfirming(true)}>
        Sign out everywhere
      </Button>
      {error && (
        <p className="mt-3 text-sm text-danger-fg" role="alert">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={confirming}
        title="Sign out of all devices?"
        description="You'll need to log in again on every device, including this one."
        confirmLabel="Sign out everywhere"
        busyLabel="Signing out…"
        busy={busy}
        onCancel={() => setConfirming(false)}
        onConfirm={async () => {
          setBusy(true);
          try {
            await api.logoutEverywhere();
            onDone();
          } catch (err) {
            setError((err as ApiError).message);
            setBusy(false);
            setConfirming(false);
          }
        }}
      />
    </Panel>
  );
}

function SecuritySection({
  user,
  onSaved,
  onSignedOut,
}: {
  user: User;
  onSaved: (user: User) => void;
  onSignedOut: () => void;
}) {
  const hasPassword = user.signInMethods?.password ?? true;
  const google = user.signInMethods?.google ?? false;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Partial<Record<'current' | 'next' | 'confirm', string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const found: typeof errors = {};
    if (hasPassword && !current) found.current = 'Enter your current password.';
    if (next.length < 8) found.next = 'Use at least 8 characters.';
    else if (hasPassword && next === current) found.next = 'Choose a different password.';
    if (confirm !== next) found.confirm = 'The two passwords don’t match.';
    setErrors(found);
    setFormError(null);
    setSaved(false);
    if (Object.keys(found).length > 0) return;
    setSaving(true);
    try {
      const { user: updated } = await api.changePassword(next, hasPassword ? current : undefined);
      onSaved(updated);
      setCurrent('');
      setNext('');
      setConfirm('');
      setSaved(true);
    } catch (err) {
      const apiError = err as ApiError;
      const details = Array.isArray(apiError.details)
        ? (apiError.details as { field?: string; message?: string }[])
        : [];
      const fieldErrors: typeof errors = {};
      for (const detail of details) {
        if (detail.field === 'currentPassword') fieldErrors.current = detail.message;
        if (detail.field === 'newPassword') fieldErrors.next = detail.message;
      }
      if (Object.keys(fieldErrors).length > 0) setErrors(fieldErrors);
      else setFormError(apiError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <Panel
        title={hasPassword ? 'Change password' : 'Set a password'}
        description={
          hasPassword
            ? 'Changing it signs you out on every other device.'
            : 'You sign in with Google. Add a password to also sign in with your email.'
        }
      >
        <form onSubmit={save} noValidate className="max-w-md space-y-5">
          {formError && <Callout tone="danger" role="alert" title={formError} />}
          {hasPassword && (
            <TextField
              label="Current password"
              type="password"
              name="current-password"
              autoComplete="current-password"
              value={current}
              onChange={setCurrent}
              error={errors.current}
            />
          )}
          <TextField
            label="New password"
            type="password"
            name="new-password"
            autoComplete="new-password"
            value={next}
            onChange={setNext}
            error={errors.next}
            hint="At least 8 characters. Avoid common passwords."
          />
          <TextField
            label="Confirm new password"
            type="password"
            name="confirm-password"
            autoComplete="new-password"
            value={confirm}
            onChange={setConfirm}
            error={errors.confirm}
          />
          <div className="flex items-center gap-4">
            <Button type="submit" loading={saving} loadingText="Saving…">
              {hasPassword ? 'Change password' : 'Set password'}
            </Button>
            {saved && (
              <span
                className="inline-flex items-center gap-1.5 text-sm font-medium text-success-fg"
                role="status"
              >
                <Check aria-hidden="true" size={16} /> Password saved
              </span>
            )}
          </div>
        </form>
      </Panel>
      <Panel title="Sign-in methods" description="Ways you can get into this account.">
        <ul className="divide-y divide-line text-sm">
          {[
            ['Email and password', hasPassword],
            ['Google', google],
          ].map(([label, on]) => (
            <li key={label as string} className="flex items-center justify-between gap-4 py-3">
              <span className="font-medium text-ink">{label}</span>
              {on ? (
                <Badge tone="new">Connected</Badge>
              ) : (
                <span className="text-ink-subtle">Not set up</span>
              )}
            </li>
          ))}
        </ul>
      </Panel>
      <SignOutEverywhere onDone={onSignedOut} />
    </div>
  );
}

/* ---------- Plan ---------- */

const longDate = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

function PlanSection({ user, notice }: { user: User; notice: string | null }) {
  const premium = user.plan === 'premium';
  const available = useBillingAvailable();
  const { pending, error, checkout, portal } = useUpgrade();
  const [subscription, setSubscription] = useState<Subscription | null>(null);

  useEffect(() => {
    let active = true;
    api
      .subscription()
      .then((result) => active && setSubscription(result.subscription))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user.plan]);

  const ends = subscription?.currentPeriodEnd
    ? longDate.format(new Date(subscription.currentPeriodEnd))
    : null;

  return (
    <Panel title="Plan" description="What your plan includes, and your subscription.">
      {notice === 'upgraded' && premium && (
        <Callout tone="success" title="Welcome to Premium" className="mb-6">
          Your new limits apply straight away.
        </Callout>
      )}
      {notice === 'cancelled' && (
        <Callout tone="info" title="Subscription cancelled" className="mb-6">
          {ends
            ? `Premium stays on until ${ends}, then your account moves to Free.`
            : 'Your account moves to Free at the end of the period.'}
        </Callout>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <p className="font-display text-2xl font-bold text-ink">{premium ? 'Premium' : 'Free'}</p>
        {premium ? <Badge tone="premium">Premium</Badge> : <Badge tone="new">Current plan</Badge>}
      </div>
      {premium && subscription && (
        <p className="mt-2 text-sm text-ink-muted" role="status">
          {subscription.status === 'past_due'
            ? 'Your last payment didn’t go through. Update your payment method to keep Premium.'
            : subscription.cancelAtPeriodEnd
              ? `Cancelled · Premium until ${ends ?? 'the end of the period'}`
              : `${subscription.interval === 'year' ? 'Yearly' : 'Monthly'} · renews ${ends ?? 'automatically'}`}
        </p>
      )}
      <ul className="mt-5 grid gap-2 text-sm text-ink-muted sm:grid-cols-2">
        {(premium
          ? [
              'Files up to 500 MB',
              'Up to 200 files per task',
              'No daily task limit (fair use)',
              'History kept for a year',
            ]
          : [
              'Files up to 50 MB',
              'Up to 30 files per task',
              '30 tasks a day',
              'History kept for 30 days',
            ]
        ).map((line) => (
          <li key={line} className="flex items-center gap-2">
            <Check aria-hidden="true" size={16} className="shrink-0 text-success-fg" />
            {line}
          </li>
        ))}
      </ul>
      {premium ? (
        subscription && (
          <Button
            variant="secondary"
            className="mt-6"
            loading={pending === 'portal'}
            loadingText="Opening…"
            onClick={portal}
          >
            Manage subscription
          </Button>
        )
      ) : (
        <div className="mt-6 rounded-lg bg-neutral-950 p-5 text-white ring-1 ring-gold-500/50">
          <p className="inline-flex items-center gap-1.5 type-overline text-gold-400">
            <Crown aria-hidden="true" size={14} /> Premium
          </p>
          <p className="mt-2 text-sm text-neutral-300">
            Files up to 500 MB, no daily limit, priority processing and a year of history.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              variant="premium"
              loading={pending === 'year'}
              loadingText="Opening checkout…"
              disabled={available === false}
              disabledReason={available === false ? 'Payments are not open yet' : undefined}
              onClick={() => checkout('year')}
            >
              Upgrade yearly
            </Button>
            <Button
              variant="ghost"
              className="text-white hover:bg-white/10"
              loading={pending === 'month'}
              loadingText="Opening checkout…"
              disabled={available === false}
              onClick={() => checkout('month')}
            >
              Monthly
            </Button>
            <Link href="/pricing" className="text-sm font-semibold text-gold-400 hover:underline">
              Compare plans
            </Link>
          </div>
          {available === false && (
            <p className="mt-3 text-sm text-neutral-400">
              Payments open soon. Nothing is charged today.
            </p>
          )}
        </div>
      )}
      {error && (
        <p className="mt-3 text-sm text-danger-fg" role="alert">
          {error}
        </p>
      )}
    </Panel>
  );
}

/* ---------- Privacy & data ---------- */

function PrivacySection({ user, onDeleted }: { user: User; onDeleted: () => void }) {
  const id = useId();
  const [confirmEmail, setConfirmEmail] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = confirmEmail.trim().toLowerCase() === user.email.toLowerCase();

  async function remove(event: React.FormEvent) {
    event.preventDefault();
    if (!matches) {
      setError('Type your account email exactly to confirm.');
      return;
    }
    setDeleting(true);
    setError(null);
    try {
      await api.deleteAccount(confirmEmail.trim());
      onDeleted();
    } catch (err) {
      setError((err as ApiError).message);
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <Panel title="Privacy & data" description="What we keep about you, and for how long.">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          {[
            [
              'Your files',
              'Deleted automatically 2 hours after each task, or sooner with “Delete now”.',
            ],
            [
              'Task history',
              `Tool, file names and status, kept for ${user.plan === 'premium' ? '365' : '30'} days.`,
            ],
            ['Account', 'Your email, optional name and appearance choice, until you delete it.'],
            ['Never', 'We never read your documents, sell your data or use it to train AI.'],
          ].map(([term, detail]) => (
            <div key={term} className="rounded-md bg-sunken p-4">
              <dt className="font-semibold text-ink">{term}</dt>
              <dd className="mt-1 text-ink-muted">{detail}</dd>
            </div>
          ))}
        </dl>
        <Link
          href="/security"
          className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-link hover:underline"
        >
          <ShieldCheck aria-hidden="true" size={16} /> Read how we protect your files
        </Link>
      </Panel>

      <section
        aria-labelledby={`${id}-danger`}
        className="rounded-xl bg-surface p-6 shadow-e1 ring-1 ring-danger-fill/50 md:p-8 dark:bg-raised"
      >
        <h2 id={`${id}-danger`} className="flex items-center gap-2 type-h3 text-danger-fg">
          <TriangleAlert aria-hidden="true" size={22} /> Delete account
        </h2>
        <p className="mt-2 max-w-2xl text-sm text-ink-muted">
          This permanently deletes your account, your task history and any result files still on our
          servers. It can’t be undone.
        </p>
        <form onSubmit={remove} noValidate className="mt-6 max-w-md">
          <label htmlFor={`${id}-confirm`} className="type-label text-ink">
            Type <span className="font-mono text-danger-fg">{user.email}</span> to confirm
          </label>
          <input
            id={`${id}-confirm`}
            value={confirmEmail}
            onChange={(event) => {
              setConfirmEmail(event.target.value);
              setError(null);
            }}
            autoComplete="off"
            spellCheck={false}
            inputMode="email"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-confirm-error` : undefined}
            className={inputClass}
          />
          {error && (
            <p id={`${id}-confirm-error`} className="mt-2 text-sm text-danger-fg" role="alert">
              {error}
            </p>
          )}
          <Button
            type="submit"
            variant="destructive"
            className="mt-5"
            loading={deleting}
            loadingText="Deleting account…"
            disabled={!matches}
            disabledReason={matches ? undefined : 'Type your account email first'}
          >
            Delete my account
          </Button>
        </form>
      </section>
    </div>
  );
}

/* ---------- Page ---------- */

export function AccountSettings() {
  const router = useRouter();
  const { push } = useToast();
  const [leaving, setLeaving] = useState(false);
  const { user, loading, setUser } = useRequireUser('/account', !leaving);
  const [tab, setTab] = useState<TabKey>('profile');
  const [billingNotice, setBillingNotice] = useState<string | null>(null);

  // ?tab=plan (from checkout, the header or the palette) opens that tab; ?billing= says why.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get('tab');
    const match = TABS.find((candidate) => candidate.key === requested);
    // Reading the address happens once, after the first render (it is not known on the server).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (match) setTab(match.key);
    setBillingNotice(params.get('billing'));
  }, []);
  const [dirty, setDirty] = useState(false);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const baseId = useId();

  // An unsaved display name survives tab switches (panels stay mounted) but not leaving the page.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  if (loading || !user) {
    return (
      <div aria-busy="true" aria-label="Loading your account" className="space-y-6">
        <div className="h-12 w-72 animate-pulse rounded-md bg-sunken" />
        <div className="h-80 animate-pulse rounded-xl bg-surface ring-1 ring-line dark:bg-raised" />
      </div>
    );
  }

  function onTabKey(event: KeyboardEvent, index: number) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    let next: number | undefined;
    if (step) next = (index + step + TABS.length) % TABS.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = TABS.length - 1;
    if (next === undefined) return;
    event.preventDefault();
    setTab(TABS[next].key);
    tabRefs.current[next]?.focus();
  }

  const signedInUser = user;
  return (
    <div className="grid gap-8 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-12">
      <div>
        <p className="type-overline text-ink-subtle">Account</p>
        <h1 className="mt-2 type-h2 text-ink">Settings</h1>
        <div
          role="tablist"
          aria-label="Account settings"
          aria-orientation="vertical"
          className="mt-6 flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible"
        >
          {TABS.map(({ key, label, Icon }, index) => (
            <button
              key={key}
              ref={(element) => {
                tabRefs.current[index] = element;
              }}
              id={`${baseId}-tab-${key}`}
              type="button"
              role="tab"
              aria-selected={tab === key}
              aria-controls={`${baseId}-panel-${key}`}
              tabIndex={tab === key ? 0 : -1}
              onClick={() => setTab(key)}
              onKeyDown={(event) => onTabKey(event, index)}
              className={cn(
                'flex shrink-0 items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm font-medium whitespace-nowrap transition-colors',
                tab === key
                  ? 'bg-surface text-ink shadow-e1 ring-1 ring-line dark:bg-raised'
                  : 'text-ink-muted hover:bg-sunken hover:text-ink'
              )}
            >
              <Icon aria-hidden="true" size={18} className={tab === key ? 'text-link' : ''} />
              {label}
              {key === 'profile' && dirty && (
                <span className="ml-auto flex items-center">
                  <span aria-hidden="true" className="size-2 rounded-full bg-warning-fill" />
                  <span className="sr-only">(unsaved changes)</span>
                </span>
              )}
            </button>
          ))}
        </div>
        <ButtonLink
          href="/dashboard"
          variant="ghost"
          size="sm"
          className="mt-6 hidden lg:inline-flex"
        >
          Back to dashboard
        </ButtonLink>
      </div>

      <div>
        {TABS.map(({ key }) => (
          <div
            key={key}
            id={`${baseId}-panel-${key}`}
            role="tabpanel"
            aria-labelledby={`${baseId}-tab-${key}`}
            hidden={tab !== key}
            tabIndex={0}
            className="outline-none"
          >
            {key === 'profile' && (
              <ProfileSection
                user={signedInUser}
                onSaved={(updated) => setUser({ ...signedInUser, ...updated })}
                onDirtyChange={setDirty}
              />
            )}
            {key === 'appearance' && (
              <AppearanceSection
                onSaved={(themePreference) => setUser({ ...signedInUser, themePreference })}
              />
            )}
            {key === 'security' && (
              <SecuritySection
                user={signedInUser}
                onSaved={(updated) => setUser({ ...signedInUser, ...updated })}
                onSignedOut={() => {
                  setLeaving(true);
                  setUser(null);
                  push({ tone: 'success', title: 'Signed out on every device' });
                  router.replace('/login');
                }}
              />
            )}
            {key === 'plan' && <PlanSection user={signedInUser} notice={billingNotice} />}
            {key === 'privacy' && (
              <PrivacySection
                user={signedInUser}
                onDeleted={() => {
                  setLeaving(true);
                  setUser(null);
                  push({
                    tone: 'success',
                    title: 'Account deleted',
                    message: 'Your account, history and files are gone.',
                  });
                  router.replace('/');
                }}
              />
            )}
          </div>
        ))}
        {dirty && tab !== 'profile' && (
          <Callout tone="warning" title="Your profile has unsaved changes" className="mt-6">
            Go back to Profile and save them before you leave.
          </Callout>
        )}
      </div>
    </div>
  );
}
