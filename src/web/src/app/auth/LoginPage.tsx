import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Field, PRIMARY_BUTTON_CLASS, TextInput, TILE_PILL_CLASS } from '../../components/formControls';
import { api, ApiError } from '../../lib/api';
import { defaultServerUrl, isDesktop, saveToken, serverUrl, setServerUrl } from '../../lib/platform';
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
      // The desktop app gets its session token in the answer (a browser gets a cookie and no body).
      const answer = await api<{ token?: string } | undefined>('/api/auth/login', {
        method: 'POST',
        body: { email: email.trim(), password },
      });
      if (answer?.token) await saveToken(answer.token);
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
      {isDesktop() && <ServerLine />}
    </AuthFrame>
  );
}

/** The desktop app's server address under the form, with Change for pointing the app at another one. */
function ServerLine() {
  const t = useT(messages);
  const [editing, setEditing] = useState(false);
  const [current, setCurrent] = useState(serverUrl);
  const [draft, setDraft] = useState(current);

  function save() {
    setServerUrl(draft);
    setCurrent(serverUrl());
    setEditing(false);
  }

  if (!editing) {
    return (
      <p className="flex flex-wrap items-center justify-center gap-x-1.5 text-sm text-ink/72">
        <span>{t.connectsTo}</span>
        <span className="font-semibold text-ink">{current || window.location.host}</span>
        <button
          type="button"
          onClick={() => {
            setDraft(current);
            setEditing(true);
          }}
          className="min-h-11 rounded-full px-2 font-semibold text-teal outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
        >
          {t.change}
        </button>
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <Field label={t.serverAddress}>
        {(control) => (
          <TextInput
            {...control}
            name="server"
            type="url"
            inputMode="url"
            placeholder={defaultServerUrl()}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              save();
            }}
          />
        )}
      </Field>
      <button type="button" onClick={save} className={TILE_PILL_CLASS}>
        {t.useServer}
      </button>
    </div>
  );
}
