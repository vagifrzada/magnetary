import { Email, NewPassword, UserName, type ProfilePatch, type SessionView } from '@magnetary/shared';
import { useState, type FormEvent } from 'react';
import { useRevalidator } from 'react-router';
import {
  Field,
  PAGE_TITLE_CLASS,
  SaveAlert,
  SubmitButton,
  TextField,
  TextInput,
  TILE_PILL_CLASS,
} from '../../components/formControls';
import { BackLink, LoadError, SkeletonRows } from '../../components/parts';
import { useToast } from '../../components/Toast';
import { formatDay } from '../../lib/format';
import { useT } from '../../lib/i18n';
import { useMe } from '../../lib/me';
import { zoneDate } from '../../lib/today';
import { issueText } from '../../lib/sheetErrors';
import { useFormErrors } from '../../lib/useFormErrors';
import { useChangePassword, useEndOtherSessions, useEndSession, useSaveProfile, useSessions } from './accountHooks';
import { messages } from './messages';

const CARD = 'flex flex-col gap-3 rounded-[26px] bg-white p-3.5';

/** Your own account: name and email, password, and the devices you are logged in on. */
export function ProfilePage() {
  const t = useT(messages);
  return (
    <div className="flex flex-col gap-3">
      <BackLink to="/settings">{t.settings}</BackLink>
      <h1 className={`px-1 ${PAGE_TITLE_CLASS}`}>{t.profile}</h1>
      <div className="grid max-w-xl gap-3 lg:max-w-4xl lg:grid-cols-2">
        <ProfileForm />
        <PasswordForm />
        <Devices />
      </div>
    </div>
  );
}

function ProfileForm() {
  const t = useT(messages);
  const me = useMe();
  const toast = useToast();
  const revalidator = useRevalidator();
  const save = useSaveProfile();
  const errors = useFormErrors(save, ['name', 'email'], {
    email_taken: { message: t.emailTaken, field: 'email' },
  });
  const [name, setName] = useState(me.name);
  const [email, setEmail] = useState(me.email);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending) return;
    const parsedName = UserName.safeParse(name);
    const parsedEmail = Email.safeParse(email);
    const clean = errors.check({
      ...(parsedName.success ? {} : { name: issueText(parsedName.error.issues[0]?.message ?? t.enterName) }),
      ...(parsedEmail.success ? {} : { email: issueText(parsedEmail.error.issues[0]?.message ?? t.enterEmail) }),
    });
    if (!clean || !parsedName.success || !parsedEmail.success) return;
    const patch: ProfilePatch = {};
    if (parsedName.data !== me.name) patch.name = parsedName.data;
    if (parsedEmail.data !== me.email) patch.email = parsedEmail.data;
    save.mutate(patch, {
      onSuccess: async () => {
        // The session gate's loader holds `me`; reloading it updates the greeting and the sidebar.
        await revalidator.revalidate();
        toast(t.profileSaved);
      },
    });
  }

  const unchanged = name.trim() === me.name && email.trim().toLowerCase() === me.email;

  return (
    <form onSubmit={submit} noValidate aria-labelledby="details-title" className={CARD}>
      <h2 id="details-title" className="text-lg font-semibold text-ink">
        {t.yourDetails}
      </h2>
      <TextField
        label={t.name}
        value={name}
        onChange={(value) => {
          setName(value);
          errors.changed('name');
        }}
        error={errors.fieldError('name')}
      />
      <Field label={t.email} hint={t.emailHint} error={errors.fieldError('email')}>
        {(control) => (
          <TextInput
            {...control}
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              errors.changed('email');
            }}
          />
        )}
      </Field>
      <div className="mt-auto flex flex-col gap-3">
        <SubmitButton pending={save.isPending} label={t.save} pendingLabel={t.saving} disabled={unchanged} />
        <SaveAlert message={errors.general} />
      </div>
    </form>
  );
}

function PasswordForm() {
  const t = useT(messages);
  const toast = useToast();
  const change = useChangePassword();
  const errors = useFormErrors(change, ['current', 'next'], {
    wrong_password: { message: t.wrongPassword, field: 'current' },
    too_many_attempts: { message: t.tooManyTries },
  });
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');

  function submit(event: FormEvent) {
    event.preventDefault();
    if (change.isPending) return;
    const parsedNext = NewPassword.safeParse(next);
    const clean = errors.check({
      ...(current === '' ? { current: t.enterCurrent } : {}),
      ...(parsedNext.success ? {} : { next: issueText(parsedNext.error.issues[0]?.message ?? t.shortPassword) }),
    });
    if (!clean) return;
    change.mutate(
      { current, next },
      {
        onSuccess: () => {
          setCurrent('');
          setNext('');
          toast(t.passwordChanged);
        },
      },
    );
  }

  return (
    <section aria-labelledby="password-title" className={CARD}>
      <div>
        <h2 id="password-title" className="text-lg font-semibold text-ink">
          {t.password}
        </h2>
        <p className="text-sm text-ink/72">{t.passwordNote}</p>
      </div>
      <form onSubmit={submit} noValidate className="flex flex-1 flex-col gap-3">
        <Field label={t.currentPassword} error={errors.fieldError('current')}>
          {(control) => (
            <TextInput
              {...control}
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(event) => {
                setCurrent(event.target.value);
                errors.changed('current');
              }}
            />
          )}
        </Field>
        <Field label={t.newPassword} hint={t.passwordHint} error={errors.fieldError('next')}>
          {(control) => (
            <TextInput
              {...control}
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(event) => {
                setNext(event.target.value);
                errors.changed('next');
              }}
            />
          )}
        </Field>
        <div className="mt-auto flex flex-col gap-3">
          <SubmitButton pending={change.isPending} label={t.changePassword} pendingLabel={t.changing} />
          <SaveAlert message={errors.general} />
        </div>
      </form>
    </section>
  );
}

const ICON_PROPS = {
  width: 20,
  height: 20,
  viewBox: '0 0 20 20',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

/** "Chrome · macOS", either part alone, or the unknown-device line: the server sends the parts, not a sentence. */
function deviceName(session: SessionView, unknown: string): string {
  const parts = [session.browser, session.system].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(' · ') : unknown;
}

/** A phone, a tablet or a laptop, by the system the device runs. */
function DeviceIcon({ system }: { system: string | null }) {
  if (system === 'iPad') {
    return (
      <svg {...ICON_PROPS}>
        <rect x="4" y="2.75" width="12" height="14.5" rx="2" />
        <path d="M9 14.75h2" />
      </svg>
    );
  }
  if (system === 'iPhone' || system === 'Android') {
    return (
      <svg {...ICON_PROPS}>
        <rect x="5.75" y="2.5" width="8.5" height="15" rx="2" />
        <path d="M9 14.75h2" />
      </svg>
    );
  }
  return (
    <svg {...ICON_PROPS}>
      <rect x="4" y="4.5" width="12" height="8.5" rx="1.5" />
      <path d="M2.5 16h15" />
    </svg>
  );
}

function Devices() {
  const t = useT(messages);
  const toast = useToast();
  const sessions = useSessions();
  const end = useEndSession();
  const endOthers = useEndOtherSessions();
  const list = sessions.data?.sessions;
  const others = list?.filter((session) => !session.current) ?? [];

  function logOut(session: SessionView) {
    end.mutate(session.id, {
      onSuccess: () => toast(t.loggedOutDevice(deviceName(session, t.unknownDevice))),
      onError: () => toast(t.deviceLogOutFailed, 'error'),
    });
  }

  function logOutOthers() {
    endOthers.mutate(undefined, {
      onSuccess: () => toast(t.loggedOutOthers),
      onError: () => toast(t.othersLogOutFailed, 'error'),
    });
  }

  return (
    <section aria-labelledby="devices-title" className={`${CARD} lg:col-span-2`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="devices-title" className="text-lg font-semibold text-ink">
          {t.devices}
        </h2>
        {others.length > 0 && (
          <button type="button" onClick={logOutOthers} disabled={endOthers.isPending} className={TILE_PILL_CLASS}>
            {t.logOutOthers}
          </button>
        )}
      </div>
      {list === undefined ? (
        sessions.isError ? (
          <LoadError
            message={t.devicesLoadFailed}
            onRetry={() => void sessions.refetch()}
            retrying={sessions.isFetching}
          />
        ) : (
          <SkeletonRows count={2} />
        )
      ) : (
        <ul className="flex flex-col divide-y divide-ink/10">
          {list.map((session) => (
            <li key={session.id} className="flex min-h-16 items-center gap-3 py-2">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-mist text-ink">
                <DeviceIcon system={session.system} />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="flex items-center gap-2 text-base font-medium text-ink">
                  <span className="truncate">{deviceName(session, t.unknownDevice)}</span>
                  {session.current && (
                    <span className="shrink-0 rounded-full bg-mint px-2.5 py-0.5 text-xs font-semibold text-ink">
                      {t.thisDevice}
                    </span>
                  )}
                </p>
                <p className="text-sm text-ink/72">
                  {session.current ? t.activeNow : t.lastUsed(formatDay(zoneDate(new Date(session.lastUsedAt))))}
                </p>
              </div>
              {!session.current && (
                <button
                  type="button"
                  onClick={() => logOut(session)}
                  disabled={end.isPending && end.variables === session.id}
                  aria-label={t.logOutDevice(deviceName(session, t.unknownDevice))}
                  className={TILE_PILL_CLASS}
                >
                  {t.logOut}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
