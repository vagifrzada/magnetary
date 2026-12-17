import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Field, PRIMARY_BUTTON_CLASS, TextInput } from '../../components/formControls';
import { api, ApiError } from '../../lib/api';
import { tr, useT } from '../../lib/i18n';
import { AuthFrame, PublicPage } from './AuthFrame';
import { messages } from './messages';

function messageFor(error: unknown): string {
  const t = tr(messages);
  if (error instanceof ApiError && error.status === 401) return t.wrongLogin;
  if (error instanceof ApiError && error.status === 429) return t.tooManyAttempts;
  return t.wentWrong;
}

export function LoginPage() {
  return (
    <PublicPage>
      <LoginForm />
    </PublicPage>
  );
}

function LoginForm() {
  const t = useT(messages);
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (email.trim() === '') {
      setError(t.enterEmail);
      return;
    }
    if (password === '') {
      setError(t.enterPassword);
      return;
    }
    setError(null);
    setPending(true);
    try {
      await api('/api/auth/login', { method: 'POST', body: { email: email.trim(), password } });
      await navigate('/', { replace: true });
    } catch (caught) {
      setError(messageFor(caught));
      setPending(false);
    }
  }

  const invalid = error === null ? undefined : true;
  const describedBy = error === null ? undefined : 'login-error';

  return (
    <AuthFrame onSubmit={submit}>
      <Field label={t.email}>
        {(control) => (
          <TextInput
            {...control}
            name="email"
            type="email"
            autoComplete="username"
            autoFocus
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={invalid}
            aria-describedby={describedBy}
          />
        )}
      </Field>
      <Field label={t.password}>
        {(control) => (
          <TextInput
            {...control}
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={invalid}
            aria-describedby={describedBy}
          />
        )}
      </Field>
      {error !== null && (
        <p id="login-error" role="alert" className="text-sm text-pomegranate">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className={`w-full ${PRIMARY_BUTTON_CLASS}`}>
        {pending ? t.loggingIn : t.logIn}
      </button>
    </AuthFrame>
  );
}
