import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { PAGE_ACTION_CLASS, PAGE_TITLE_CLASS } from '../../components/formControls';
import { useToast } from '../../components/Toast';
import { api, ApiError } from '../../lib/api';
import { textOf, useT } from '../../lib/i18n';
import { settingsSections, useModules } from '../../modules/context';
import type { SettingsSection } from '../../modules/types';
import { useMe } from '../../lib/me';
import { saveToken } from '../../lib/platform';
import { offlineEnabled } from '../../offline/enabled';
import { useOfflineLogOut } from '../../offline/useOfflineLogOut';
import { AppearanceIcon, FamilyIcon, HomeLayoutIcon, LogOutIcon, ProfileIcon, RegionIcon } from './icons';
import { messages } from './messages';

/** The sections the shell itself provides; modules add theirs through `WebModule.settings`. */
const PROFILE_SECTION: SettingsSection = {
  id: 'profile',
  get label() {
    return textOf({ en: 'Profile', az: 'Profil' });
  },
  get description() {
    return textOf({
      en: 'Your name, email, password and devices.',
      az: 'Adınız, e-poçtunuz, şifrəniz və cihazlarınız.',
    });
  },
  to: '/settings/profile',
  order: 8,
  icon: ProfileIcon,
};

const APPEARANCE_SECTION: SettingsSection = {
  id: 'appearance',
  get label() {
    return textOf({ en: 'Appearance', az: 'Görünüş' });
  },
  get description() {
    return textOf({ en: 'Light, dark or follow your device.', az: 'Açıq, tünd və ya cihazınıza uyğun.' });
  },
  to: '/settings/appearance',
  order: 10,
  icon: AppearanceIcon,
};

const REGION_SECTION: SettingsSection = {
  id: 'region',
  get label() {
    return textOf({ en: 'Region', az: 'Region' });
  },
  get description() {
    return textOf({
      en: 'Time zone and weather city, found for you.',
      az: 'Saat qurşağı və hava şəhəri, sizin üçün avtomatik tapılır.',
    });
  },
  to: '/settings/region',
  order: 12,
  icon: RegionIcon,
};

const HOME_SECTION: SettingsSection = {
  id: 'home',
  get label() {
    return textOf({ en: 'Home', az: 'Əsas' });
  },
  get description() {
    return textOf({
      en: 'Choose the tiles on Home and their order.',
      az: 'Əsas səhifədəki kartları və sıralarını seçin.',
    });
  },
  to: '/settings/home',
  order: 14,
  icon: HomeLayoutIcon,
};

/** Who is in the family: invite links, reset links and turning a member off. Only the admin has it. */
const FAMILY_SECTION: SettingsSection = {
  id: 'family',
  get label() {
    return textOf({ en: 'Family', az: 'Ailə' });
  },
  get description() {
    return textOf({
      en: 'Invite people and manage their accounts.',
      az: 'İnsanları dəvət edin və hesablarını idarə edin.',
    });
  },
  to: '/settings/family',
  order: 30,
  icon: FamilyIcon,
};

/** The settings hub: Log out beside the title, then one card for each section, from the modules and the shell, two
 * to a row on wider screens and all the same height, so the grid lines up whatever each description's length. */
export function SettingsPage() {
  const t = useT(messages);
  const admin = useMe().role === 'admin';
  const sections = [
    PROFILE_SECTION,
    APPEARANCE_SECTION,
    REGION_SECTION,
    HOME_SECTION,
    ...(admin ? [FAMILY_SECTION] : []),
    ...settingsSections(useModules()),
  ].sort((a, b) => a.order - b.order);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <h1 className={PAGE_TITLE_CLASS}>{t.settings}</h1>
        <LogOut />
      </div>
      <ul className="grid auto-rows-fr gap-3 sm:grid-cols-2">
        {sections.map((section) => (
          <li key={section.id}>
            <SectionCard section={section} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function SectionCard({ section }: { section: SettingsSection }) {
  return (
    <Link
      to={section.to}
      className="card-link flex h-full min-h-11 items-center gap-3 rounded-[26px] bg-white p-3.5 text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
    >
      <span
        aria-hidden="true"
        className="flex size-10 shrink-0 items-center justify-center rounded-[14px] bg-mist text-teal"
      >
        <section.icon />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-base font-bold">{section.label}</span>
        <span className="text-sm text-ink/72">{section.description}</span>
      </span>
      <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 shrink-0 text-ink/72">
        <path
          d="m8 4 6 6-6 6"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </Link>
  );
}

/** Ends the session and forgets everything loaded, so the next person at this browser sees nothing. */
function LogOut() {
  const t = useT(messages);
  const client = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const offline = useOfflineLogOut(t.logOutFailed);

  async function logOut() {
    // Offline mode logs out without needing the server, and wipes what it kept on this device.
    if (offlineEnabled()) {
      offline.start();
      return;
    }
    if (pending) return;
    setPending(true);
    try {
      await api<void>('/api/auth/logout', { method: 'POST' });
    } catch (error) {
      // A 401 means the session had already ended, which is all logging out asks for.
      if (!(error instanceof ApiError && error.status === 401)) {
        toast(t.logOutFailed, 'error');
        setPending(false);
        return;
      }
    }
    client.clear();
    await saveToken(null);
    await navigate('/login', { replace: true });
  }

  const busy = pending || offline.pending;
  return (
    <>
      <button type="button" onClick={logOut} disabled={busy} className={PAGE_ACTION_CLASS}>
        <LogOutIcon />
        {busy ? t.loggingOut : t.logOut}
      </button>
      {offlineEnabled() && offline.dialog}
    </>
  );
}
