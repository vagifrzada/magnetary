import type { FamilyMember } from '@magnetary/shared';
import { useId, useState } from 'react';
import { PAGE_ACTION_CLASS, PAGE_TITLE_CLASS, PlusIcon, TILE_PILL_CLASS } from '../../components/formControls';
import { BackLink, LoadError, SkeletonRows } from '../../components/parts';
import { Switch } from '../../components/Switch';
import { useToast } from '../../components/Toast';
import { formatDay } from '../../lib/format';
import { useT } from '../../lib/i18n';
import { useMe } from '../../lib/me';
import { webOrigin } from '../../lib/platform';
import { zoneDate } from '../../lib/today';
import { NotFoundPage } from '../NotFoundPage';
import { useCreateInvite, useCreateResetLink, useFamily, useSetMemberDisabled } from './familyHooks';
import { messages } from './messages';

/** The link just made, with what to say under it. */
type MadeLink = { url: string; title: string; lasts: string };

/** The family page: who has an account, invite links, reset links and turning a member off. Only the admin sees it. */
export function FamilyPage() {
  return useMe().role === 'admin' ? <FamilyAdmin /> : <NotFoundPage />;
}

function FamilyAdmin() {
  const t = useT(messages);
  const me = useMe();
  const toast = useToast();
  const family = useFamily();
  const invite = useCreateInvite();
  const reset = useCreateResetLink();
  const setDisabled = useSetMemberDisabled();
  const [link, setLink] = useState<MadeLink | null>(null);

  function makeInvite() {
    invite.mutate(undefined, {
      onSuccess: ({ path }) => {
        setLink({ url: webOrigin() + path, title: t.inviteLink, lasts: t.inviteLasts });
        toast(t.inviteMade);
      },
      onError: () => toast(t.linkFailed, 'error'),
    });
  }

  function makeResetLink(member: FamilyMember) {
    reset.mutate(member.id, {
      onSuccess: ({ path }) => {
        setLink({
          url: webOrigin() + path,
          title: t.resetLinkFor(member.name),
          lasts: t.resetLasts,
        });
        toast(t.resetMade);
      },
      onError: () => toast(t.linkFailed, 'error'),
    });
  }

  function toggle(member: FamilyMember, on: boolean) {
    setDisabled.mutate(
      { userId: member.id, disabled: !on },
      {
        onSuccess: () => toast(on ? t.turnedOn(member.name) : t.turnedOff(member.name)),
        onError: () => toast(on ? t.turnOnFailed(member.name) : t.turnOffFailed(member.name), 'error'),
      },
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <BackLink to="/settings">{t.settings}</BackLink>
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <h1 className={PAGE_TITLE_CLASS}>{t.family}</h1>
        <button type="button" onClick={makeInvite} disabled={invite.isPending} className={PAGE_ACTION_CLASS}>
          <PlusIcon />
          {t.makeInvite}
        </button>
      </div>
      {link && <LinkBox key={link.url} link={link} />}
      {family.isPending ? (
        <SkeletonRows count={3} />
      ) : family.isError ? (
        <LoadError
          message={t.familyLoadFailed}
          onRetry={() => void family.refetch()}
          retrying={family.isFetching}
        />
      ) : (
        <ul className="flex flex-col gap-2.5">
          {family.data.map((member) => (
            <li key={member.id}>
              <MemberRow
                member={member}
                isMe={member.id === me.id}
                onToggle={(on) => toggle(member, on)}
                onReset={() => makeResetLink(member)}
                resetting={reset.isPending && reset.variables === member.id}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type MemberRowProps = {
  member: FamilyMember;
  isMe: boolean;
  onToggle: (on: boolean) => void;
  onReset: () => void;
  resetting: boolean;
};

function MemberRow({ member, isMe, onToggle, onReset, resetting }: MemberRowProps) {
  const t = useT(messages);
  const lastSeen = member.lastSeenAt ? t.lastSeen(formatDay(zoneDate(new Date(member.lastSeenAt)))) : t.notSeen;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[26px] bg-white p-3.5">
      <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
        <p className="flex items-center gap-2 text-base font-bold text-ink">
          <span className="truncate">{member.name}</span>
          {member.role === 'admin' && (
            <span className="shrink-0 rounded-full bg-lilac px-2.5 py-0.5 text-xs font-semibold text-ink">
              {t.admin}
            </span>
          )}
          {isMe && <span className="shrink-0 text-sm font-medium text-ink/72">{t.you}</span>}
        </p>
        <p className="truncate text-sm text-ink/72">{member.email}</p>
        <p className="text-sm text-ink/72">{lastSeen}</p>
      </div>
      {/* Nothing to manage on your own row: your name lives under Settings → Profile. */}
      {!isMe && (
        <div className="flex items-center gap-3">
          <div role="group" aria-label={member.name}>
            <Switch label={t.on} checked={!member.disabled} onChange={onToggle} />
          </div>
          <button type="button" onClick={onReset} disabled={resetting} className={TILE_PILL_CLASS}>
            {t.resetLink}
          </button>
        </div>
      )}
    </div>
  );
}

/** The link just made in a box, with a Copy button. It works once, so it is only ever shown here. */
function LinkBox({ link }: { link: MadeLink }) {
  const t = useT(messages);
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const inputId = useId();

  async function copy() {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
    } catch {
      toast(t.copyFailed, 'error');
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-[26px] bg-white p-3.5">
      <label htmlFor={inputId} className="text-sm font-medium text-ink">
        {link.title}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={inputId}
          readOnly
          value={link.url}
          onFocus={(event) => event.target.select()}
          className="h-12 min-w-0 flex-1 basis-56 rounded-[14px] border border-teal/55 bg-white px-3.5 text-base text-ink focus:border-teal focus:outline-2 focus:-outline-offset-2 focus:outline-teal"
        />
        <button type="button" onClick={() => void copy()} className={TILE_PILL_CLASS}>
          {copied ? t.copied : t.copy}
        </button>
      </div>
      <p className="text-sm text-ink/72">{link.lasts}</p>
    </div>
  );
}
