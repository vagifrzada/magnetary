import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { api, ApiError } from '../../lib/api';

function messageFor(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) return 'Wrong password. Try again.';
  if (error instanceof ApiError && error.status === 429) {
    return 'Too many attempts. Try again in 15 minutes.';
  }
  return 'Something went wrong. Try again.';
}

export function LoginPage() {
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (password === '') {
      setError('Enter your password.');
      return;
    }
    setError(null);
    setPending(true);
    try {
      await api('/api/auth/login', { method: 'POST', body: { password } });
      await navigate('/', { replace: true });
    } catch (caught) {
      setError(messageFor(caught));
      setPending(false);
    }
  }

  return (
    <main className="flex min-h-dvh flex-col justify-center bg-caspian px-6 py-10 text-seaglass">
      <form onSubmit={submit} noValidate className="mx-auto w-full max-w-sm">
        <h1 className="text-4xl font-semibold tracking-tight">Board</h1>
        <label htmlFor="password" className="mt-10 block text-sm font-medium">
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          aria-invalid={error !== null}
          aria-describedby={error === null ? undefined : 'login-error'}
          className="mt-2 w-full rounded-xl bg-surface px-4 py-3 text-base text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-seaglass"
        />
        {error !== null && (
          <p
            id="login-error"
            role="alert"
            className="mt-3 rounded-lg bg-surface px-3 py-2 text-sm text-pomegranate"
          >
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={pending}
          className="mt-6 w-full rounded-xl bg-seaglass px-4 py-3 text-base font-semibold text-caspian outline-offset-2 focus-visible:outline-2 focus-visible:outline-seaglass disabled:opacity-70"
        >
          {pending ? 'Logging in…' : 'Log in'}
        </button>
      </form>
    </main>
  );
}
