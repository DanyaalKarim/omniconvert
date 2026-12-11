'use client';
/**
 * Sign-in and sign-up — OC-UXD-001 §7.6. Labels above fields, errors next to the field they
 * belong to, a show/hide password toggle, and no login wall: the tools work without this.
 */
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, api } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { TextField } from '@/components/ui/TextField';
import { useSession } from '@/components/layout/SessionProvider';
import { useTheme } from '@/components/layout/ThemeProvider';
import { useToast } from '@/components/ui/Toast';
import { GoogleButton, useGoogleEnabled } from './GoogleButton';

/** Messages for ?error= when the API sends the browser back from Google. */
const RETURN_ERRORS: Record<string, string> = {
  google: 'Google sign-in didn’t finish. Please try again, or use your email and password.',
  google_unavailable: 'Google sign-in isn’t available right now. Use your email and password.',
};

type Errors = Partial<Record<'name' | 'email' | 'password', string>>;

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
  const googleEnabled = useGoogleEnabled();
  const returnError = RETURN_ERRORS[params.get('error') ?? ''] ?? null;
  const nextParam = params.get('next');
  const nextPath =
    nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : undefined;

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
      router.push(nextPath ?? '/');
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
      {googleEnabled && (
        <div className="mt-8">
          <GoogleButton
            next={nextPath}
            label={register ? 'Sign up with Google' : 'Continue with Google'}
          />
          <div
            className="mt-6 flex items-center gap-3 type-caption text-ink-subtle"
            aria-hidden="true"
          >
            <span className="h-px flex-1 bg-line" />
            or with email
            <span className="h-px flex-1 bg-line" />
          </div>
        </div>
      )}
      <form
        noValidate
        onSubmit={onSubmit}
        className={googleEnabled ? 'mt-6 space-y-5' : 'mt-8 space-y-5'}
      >
        {(formError ?? returnError) && (
          <Callout tone="danger" role="alert" title={(formError ?? returnError) as string} />
        )}
        {register && (
          <TextField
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
        <TextField
          label="Email"
          type="email"
          name="email"
          autoComplete="email"
          value={email}
          onChange={setEmail}
          error={errors.email}
        />
        <TextField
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
