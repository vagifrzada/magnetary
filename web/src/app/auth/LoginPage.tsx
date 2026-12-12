import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { PRIMARY_BUTTON_CLASS, TextInput } from '../../components/formControls';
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
    <main className="flex min-h-dvh flex-col justify-center bg-mist px-6 py-10 text-ink">
      <form onSubmit={submit} noValidate className="mx-auto w-full max-w-sm">
        <h1 className="text-[32px] leading-tight font-extrabold tracking-[-0.02em]">Magnetary</h1>
        <div className="mt-6 rounded-[26px] bg-white p-3.5">
          <label htmlFor="password" className="block text-sm font-medium">
            Password
          </label>
          <TextInput
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={error !== null}
            aria-describedby={error === null ? undefined : 'login-error'}
            className="mt-1.5"
          />
          {error !== null && (
            <p id="login-error" role="alert" className="mt-3 text-sm text-pomegranate">
              {error}
            </p>
          )}
          <button type="submit" disabled={pending} className={`mt-4 w-full ${PRIMARY_BUTTON_CLASS}`}>
            {pending ? 'Logging in…' : 'Log in'}
          </button>
        </div>
      </form>
    </main>
  );
}
