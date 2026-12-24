import { loginSchema, PASSWORD_MIN_LENGTH, registerSchema } from '@orkivo/shared';
import { Workflow } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { useAuth } from '../auth/auth-context';
import type { FromState } from '../auth/guards';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Field } from '../components/ui/field';
import { Alert, errorMessage } from '../components/ui/states';
import { ApiError } from '../lib/api-client';

type Mode = 'login' | 'register';
type FieldErrors = Partial<Record<'email' | 'password', string>>;

const TEXT = {
  login: {
    title: 'Log in to Orkivo',
    submit: 'Log in',
    other: 'Create an account',
    to: '/register',
  },
  register: {
    title: 'Create your account',
    submit: 'Create account',
    other: 'I already have an account',
    to: '/login',
  },
} as const;

export function AuthPage({ mode }: { mode: Mode }) {
  const auth = useAuth();
  const location = useLocation();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const text = TEXT[mode];

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    const parsed = (mode === 'login' ? loginSchema : registerSchema).safeParse(data);
    if (!parsed.success) {
      const errors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof FieldErrors;
        errors[key] ??= issue.message;
      }
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setFormError(undefined);
    setSubmitting(true);
    try {
      // On success the session changes and GuestOnly sends the user on.
      await (mode === 'login' ? auth.login(parsed.data) : auth.register(parsed.data));
    } catch (error) {
      setFormError(
        error instanceof ApiError && error.code === 'RATE_LIMITED'
          ? 'Too many attempts. Wait a few minutes and try again.'
          : errorMessage(error),
      );
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-sm p-8">
        <div className="mb-6 flex items-center gap-2">
          <Workflow aria-hidden className="size-6 text-brand-600" />
          <h1 className="text-xl font-semibold">{text.title}</h1>
        </div>
        <form noValidate onSubmit={(event) => void onSubmit(event)} className="space-y-4">
          {formError && <Alert>{formError}</Alert>}
          <Field
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            required
            error={fieldErrors.email}
          />
          <Field
            label="Password"
            name="password"
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            required
            error={fieldErrors.password}
            hint={mode === 'register' ? `At least ${PASSWORD_MIN_LENGTH} characters` : undefined}
          />
          <Button type="submit" loading={submitting} className="w-full">
            {text.submit}
          </Button>
        </form>
        <p className="mt-6 text-center text-sm">
          <Link
            to={text.to}
            state={location.state as FromState | null}
            className="text-brand-600 hover:underline dark:text-brand-300"
          >
            {text.other}
          </Link>
        </p>
      </Card>
    </div>
  );
}
