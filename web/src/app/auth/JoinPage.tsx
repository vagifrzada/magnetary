import { Email, NewPassword, UserName } from '@magnetary/shared';
import { useState, type FormEvent } from 'react';
import { Link, useLoaderData, useNavigate, useParams } from 'react-router';
import { Field, PRIMARY_BUTTON_CLASS, TextInput } from '../../components/formControls';
import { api, ApiError } from '../../lib/api';
import { useT } from '../../lib/i18n';
import { issueText } from '../../lib/sheetErrors';
import { AuthFrame, PublicPage } from './AuthFrame';
import { messages } from './messages';
import { ExpiredLink, type LinkData } from './links';

type Fields = 'name' | 'email' | 'password';
type Failure = 'email_taken' | 'link_expired' | 'other';

/** The invite page: a new family member picks a name, an email and a password and is logged in. */
export function JoinPage() {
  return (
    <PublicPage>
      <JoinForm />
    </PublicPage>
  );
}

function JoinForm() {
  const t = useT(messages);
  const { link } = useLoaderData<LinkData>();
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState(link?.email ?? '');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Partial<Record<Fields, string>>>({});
  const [failure, setFailure] = useState<Failure | null>(null);
  const [pending, setPending] = useState(false);

  if (link === null || failure === 'link_expired') return <ExpiredLink />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const parsed = {
      name: UserName.safeParse(name),
      email: Email.safeParse(email),
      password: NewPassword.safeParse(password),
    };
    const found: Partial<Record<Fields, string>> = {};
    for (const field of ['name', 'email', 'password'] as const) {
      const result = parsed[field];
      if (!result.success) found[field] = issueText(result.error.issues[0]!.message);
    }
    setErrors(found);
    setFailure(null);
    if (!parsed.name.success || !parsed.email.success || !parsed.password.success) return;
    setPending(true);
    try {
      await api('/api/auth/join', {
        method: 'POST',
        body: { token, name: parsed.name.data, email: parsed.email.data, password },
      });
      await navigate('/', { replace: true });
    } catch (caught) {
      setFailure(
        caught instanceof ApiError && caught.code === 'email_taken'
          ? 'email_taken'
          : caught instanceof ApiError && caught.status === 410
            ? 'link_expired'
            : 'other',
      );
      setPending(false);
    }
  }

  return (
    <AuthFrame onSubmit={submit}>
      <p className="text-base text-ink">{t.invited}</p>
      <Field label={t.name} error={errors.name}>
        {(control) => (
          <TextInput
            {...control}
            name="name"
            type="text"
            autoComplete="name"
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </Field>
      <Field label={t.email} error={errors.email}>
        {(control) => (
          <TextInput
            {...control}
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        )}
      </Field>
      <Field label={t.password} hint={t.passwordHint} error={errors.password}>
        {(control) => (
          <TextInput
            {...control}
            name="password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        )}
      </Field>
      {failure === 'email_taken' && (
        <p role="alert" className="text-sm text-pomegranate">
          {t.emailTaken}{' '}
          <Link
            to="/login"
            className="font-semibold text-teal underline outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
          >
            {t.logInInstead}
          </Link>
        </p>
      )}
      {failure === 'other' && (
        <p role="alert" className="text-sm text-pomegranate">
          {t.wentWrong}
        </p>
      )}
      <button type="submit" disabled={pending} className={`w-full ${PRIMARY_BUTTON_CLASS}`}>
        {pending ? t.creatingAccount : t.createAccount}
      </button>
    </AuthFrame>
  );
}
