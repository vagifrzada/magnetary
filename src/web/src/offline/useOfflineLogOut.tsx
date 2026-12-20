import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useToast } from '../components/Toast';
import { api, ApiError } from '../lib/api';
import { useT } from '../lib/i18n';
import { authToken, saveToken } from '../lib/platform';
import { serverDown } from './connection';
import { messages } from './messages';
import { resetOutbox, waitingCount } from './outbox';
import { addRevoke, blockCacheWrites, wipeOfflineData } from './store';
import { isUnreachable } from './unreachable';

/**
 * Log out while offline mode is on: it works without the server. With changes waiting it asks first; then everything
 * kept on this device (the saved cache, the queue, Couldn’t sync, the saved `me`, the token) goes at once, so the next
 * person at this computer sees nothing. If the server can't be reached the old token waits in a list and ends its
 * session as soon as the server answers.
 */
export function useOfflineLogOut(failedText: string): {
  start: () => void;
  pending: boolean;
  dialog: ReactNode;
} {
  const t = useT(messages);
  const client = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);

  async function run() {
    setPending(true);
    const token = authToken();
    if (serverDown()) {
      if (token !== null) addRevoke(token);
    } else {
      try {
        await api<void>('/api/auth/logout', { method: 'POST' });
      } catch (error) {
        if (isUnreachable(error)) {
          if (token !== null) addRevoke(token);
        } else if (!(error instanceof ApiError && error.status === 401)) {
          // A 401 means the session had already ended, which is all logging out asks for.
          toast(failedText, 'error');
          setPending(false);
          setAsking(false);
          return;
        }
      }
    }
    blockCacheWrites();
    client.clear();
    resetOutbox(client);
    await wipeOfflineData();
    await saveToken(null);
    await navigate('/login', { replace: true });
  }

  function start() {
    if (pending) return;
    if (waitingCount() > 0) setAsking(true);
    else void run();
  }

  const dialog = (
    <ConfirmDialog
      open={asking}
      title={t.logOutTitle}
      message={t.logOutMessage(waitingCount())}
      confirmLabel={t.logOut}
      pending={pending}
      onConfirm={() => void run()}
      onCancel={() => setAsking(false)}
    />
  );
  return { start, pending, dialog };
}
