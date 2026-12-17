import { NewPassword } from '@magnetary/shared';
import { useState, type FormEvent } from 'react';
import { useLoaderData, useNavigate, useParams } from 'react-router';
import { Field, PRIMARY_BUTTON_CLASS, TextInput } from '../../components/formControls';
import { api, ApiError } from '../../lib/api';
import { issueText } from '../../lib/sheetErrors';
import { useT } from '../../lib/i18n';
import { AuthFrame, PublicPage } from './AuthFrame';
import { messages } from './messages';
import { ExpiredLink, type LinkData } from './links';

/** The reset page: someone whose password the admin reset picks a new one and is logged in. */
export function ResetPage() {
  return (
    <PublicPage>
      <ResetForm />
    </PublicPage>
  );
}

function ResetForm() {
  const t = useT(messages);
  const { link } = useLoaderData<LinkData>();
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [pending, setPending] = useState(false);

  if (link === null || expired) return <ExpiredLink />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const parsed = NewPassword.safeParse(password);
    if (!parsed.success) {
      setError(issueText(parsed.error.issues[0]!.message));
      return;
    }
    setError(null);
    setPending(true);
    try {
      await api('/api/auth/reset', { method: 'POST', body: { token, password } });
      await navigate('/', { replace: true });
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 410) setExpired(true);
      else setError(t.wentWrong);
      setPending(false);
    }
  }

  return (
    <AuthFrame onSubmit={submit}>
      {link.email !== null && <p className="text-base text-ink">{t.choosePassword(link.email)}</p>}
      <Field label={t.newPassword} hint={t.passwordHint} error={error}>
        {(control) => (
          <TextInput
            {...control}
            name="password"
            type="password"
            autoComplete="new-password"
            autoFocus
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        )}
      </Field>
      <button type="submit" disabled={pending} className={`w-full ${PRIMARY_BUTTON_CLASS}`}>
        {pending ? t.saving : t.savePassword}
      </button>
    </AuthFrame>
  );
}
