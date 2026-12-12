import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { SECONDARY_BUTTON_CLASS } from '../../../components/formControls';
import { useToast } from '../../../components/Toast';
import { api, ApiError } from '../../../lib/api';
import { CategoryLimitsList } from './CategoryLimitsList';

export function SettingsPage() {
  return (
    <div className="flex flex-col gap-5">
      <h1 className="px-1 text-[32px] leading-none font-extrabold tracking-[-0.02em] text-ink">Settings</h1>
      <CategoryLimitsList />
      <LogOut />
    </div>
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
        toast('Couldn’t log out. Try again.');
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
