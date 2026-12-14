import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { PAGE_TITLE_CLASS, SECONDARY_BUTTON_CLASS } from '../../components/formControls';
import { CARD_GRID } from '../../components/parts';
import { useToast } from '../../components/Toast';
import { api, ApiError } from '../../lib/api';
import { settingsSections, useModules } from '../../modules/context';
import type { SettingsSection } from '../../modules/types';
import { AppearanceIcon } from './icons';

/** The sections the shell itself provides; modules add theirs through `WebModule.settings`. */
const APPEARANCE_SECTION: SettingsSection = {
  id: 'appearance',
  label: 'Appearance',
  description: 'Light, dark or follow your device.',
  to: '/settings/appearance',
  order: 10,
  icon: AppearanceIcon,
};

/** The settings hub: one card for each section, from the modules and the shell, and Log out below them. */
export function SettingsPage() {
  const sections = [APPEARANCE_SECTION, ...settingsSections(useModules())].sort((a, b) => a.order - b.order);

  return (
    <div className="flex flex-col gap-5">
      <h1 className={`px-1 ${PAGE_TITLE_CLASS}`}>Settings</h1>
      <ul className={CARD_GRID}>
        {sections.map((section) => (
          <li key={section.id}>
            <SectionCard section={section} />
          </li>
        ))}
      </ul>
      <LogOut />
    </div>
  );
}

function SectionCard({ section }: { section: SettingsSection }) {
  return (
    <Link
      to={section.to}
      className="card-link flex min-h-11 items-center gap-3 rounded-[26px] bg-white p-3.5 text-ink outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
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

/** Ends the session and forgets everything loaded, so the next person at the phone sees nothing. */
function LogOut() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [pending, setPending] = useState(false);

  async function logOut() {
    if (pending) return;
    setPending(true);
    try {
      await api<void>('/api/auth/logout', { method: 'POST' });
    } catch (error) {
      // A 401 means the session had already ended, which is all logging out asks for.
      if (!(error instanceof ApiError && error.status === 401)) {
        toast('Couldn’t log out. Try again.', 'error');
        setPending(false);
        return;
      }
    }
    await navigate('/login', { replace: true });
    client.clear();
  }

  return (
    <button type="button" onClick={logOut} disabled={pending} className={SECONDARY_BUTTON_CLASS}>
      {pending ? 'Logging out…' : 'Log out'}
    </button>
  );
}
