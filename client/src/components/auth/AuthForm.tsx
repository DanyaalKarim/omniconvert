'use client';
/**
 * Sign-in and sign-up — OC-UXD-001 §7.6. Labels above fields, errors next to the field they
 * belong to, a show/hide password toggle, and no login wall: the tools work without this.
 */
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useId, useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { ApiError, api } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { useSession } from '@/components/layout/SessionProvider';
import { useTheme } from '@/components/layout/ThemeProvider';
import { useToast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';

type Errors = Partial<Record<'name' | 'email' | 'password', string>>;

function Field({
  label,
  type,
  name,
  autoComplete,
  error,
  hint,
  optional,
  value,
  onChange,
}: {
  label: string;
  type: string;
  name: string;
  autoComplete: string;
  error?: string;
  hint?: string;
  optional?: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const isPassword = type === 'password';
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ');
  return (
    <div>
      <label htmlFor={id} className="type-label text-ink">
        {label}
        {optional && <span className="ml-1 font-normal text-ink-subtle">(optional)</span>}
      </label>
      <div className="relative mt-1.5">
        <input
          id={id}
          name={name}
          type={isPassword && visible ? 'text' : type}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={cn(
            'h-12 w-full rounded-sm border bg-surface px-4 text-base text-ink placeholder:text-ink-subtle focus:ring-4 focus:outline-none dark:bg-sunken',
            isPassword && 'pr-12',
            error
              ? 'border-danger-fg focus:ring-danger-bg'
              : 'border-line-strong focus:border-action focus:ring-primary-200 dark:focus:ring-primary-500/25'
          )}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setVisible((current) => !current)}
            aria-label={visible ? 'Hide password' : 'Show password'}
            aria-pressed={visible}
            className="absolute top-1/2 right-1 grid size-10 -translate-y-1/2 place-items-center rounded-sm text-ink-subtle hover:text-ink"
          >
            {visible ? (
              <EyeOff aria-hidden="true" size={18} />
            ) : (
              <Eye aria-hidden="true" size={18} />
            )}
          </button>
        )}
      </div>
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1.5 type-caption text-ink-subtle">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-sm text-danger-fg">
          {error}
        </p>
      )}
    </div>
  );
}

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const router = useRouter();
  const params = useSearchParams();
  const { setUser } = useSession();
  const { preference } = useTheme();
  const { push } = useToast();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const register = mode === 'register';

  function check(): Errors {
    const next: Errors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
      next.email = 'Enter a valid email address.';
    if (!password) next.password = 'Enter your password.';
    else if (register && password.length < 8) next.password = 'Use at least 8 characters.';
    return next;
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const next = check();
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0) {
      document.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    setSubmitting(true);
    try {
      let { user } = register
        ? await api.register(email.trim(), password, name.trim() || undefined)
        : await api.login(email.trim(), password);
      // A new account keeps the look the visitor already chose as a guest.
      if (register && preference !== 'system') {
        const fallback = user;
        user = await api
          .updateAccount({ themePreference: preference })
          .then((result) => result.user)
          .catch(() => fallback);
      }
      setUser(user);
      push({
        tone: 'success',
        title: register ? 'Welcome to OmniConvert' : 'Signed in',
        message: register ? 'Your account is ready.' : undefined,
      });
      const target = params.get('next');
      router.push(target && target.startsWith('/') && !target.startsWith('//') ? target : '/');
    } catch (error) {
      const apiError = error as ApiError;
      const fieldErrors: Errors = {};
      if (Array.isArray(apiError.details)) {
        for (const detail of apiError.details as { field?: string; message?: string }[]) {
          if (
            detail.field &&
            detail.message &&
            ['name', 'email', 'password'].includes(detail.field)
          ) {
            fieldErrors[detail.field as keyof Errors] = detail.message;
          }
        }
      }
      if (Object.keys(fieldErrors).length > 0) setErrors(fieldErrors);
      else setFormError(apiError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[440px] rounded-xl bg-surface p-8 shadow-e3 ring-1 ring-line hairline-top animate-rise md:p-10 dark:bg-raised">
      <h1 className="type-h2 text-ink">{register ? 'Create your account' : 'Welcome back'}</h1>
      <p className="mt-2 text-ink-muted">
        {register
          ? 'Free forever. Keep your history and get bigger limits.'
          : 'Log in to see your history and plan.'}
      </p>
      <form noValidate onSubmit={onSubmit} className="mt-8 space-y-5">
        {formError && <Callout tone="danger" role="alert" title={formError} />}
        {register && (
          <Field
            label="Name"
            type="text"
            name="name"
            autoComplete="name"
            optional
            value={name}
            onChange={setName}
            error={errors.name}
          />
        )}
        <Field
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          value={email}
          onChange={setEmail}
          error={errors.email}
        />
        <Field
          label="Password"
          type="password"
          name="password"
          autoComplete={register ? 'new-password' : 'current-password'}
          value={password}
          onChange={setPassword}
          error={errors.password}
          hint={register ? 'At least 8 characters. Avoid common passwords.' : undefined}
        />
        <Button
          type="submit"
          variant="primary"
          size="lg"
          className="w-full"
          loading={submitting}
          loadingText={register ? 'Creating account…' : 'Logging in…'}
        >
          {register ? 'Create account' : 'Log in'}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-ink-muted">
        {register ? 'Already have an account? ' : 'New to OmniConvert? '}
        <Link
          href={register ? '/login' : '/register'}
          className="font-semibold text-link underline-offset-4 hover:underline"
        >
          {register ? 'Log in' : 'Create a free account'}
        </Link>
      </p>
      <p className="mt-3 text-center type-caption text-ink-subtle">
        No account needed to use the tools.
      </p>
    </div>
  );
}
