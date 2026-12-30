import type { QueryClient } from '@tanstack/react-query';
import { defaultShouldDehydrateQuery } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { useEffect, useState, type ReactNode } from 'react';
import { useMe } from '../lib/me';
import { useModules } from '../modules/context';
import { restoreOutbox, setRegistry } from './outbox';
import { CACHE_BUSTER, CACHE_MAX_AGE_MS, createCachePersister, setActiveUser } from './store';

/**
 * Stands in for `QueryClientProvider` while offline mode is on: the same provider, plus a saved copy of the cache on
 * this device (one for each person, 30 days, dropped when `CACHE_BUSTER` changes) that is restored first. The changes waiting
 * for the server are saved with it and, once restored, get their function back and go on (`restoreOutbox`).
 */
export function OfflineQueryProvider({ client, children }: { client: QueryClient; children: ReactNode }) {
  const userId = useMe().id;
  const modules = useModules();
  const [persister] = useState(() => {
    setRegistry(modules);
    setActiveUser(userId);
    return createCachePersister(userId);
  });

  // Asks the browser never to clear this copy to make room: it may hold changes the server hasn't seen.
  useEffect(() => void navigator.storage?.persist?.().catch(() => undefined), []);

  return (
    <PersistQueryClientProvider
      client={client}
      persistOptions={{
        persister,
        maxAge: CACHE_MAX_AGE_MS,
        buster: CACHE_BUSTER,
        dehydrateOptions: {
          // The cache is saved as text, which can't hold a file.
          shouldDehydrateQuery: (query) => defaultShouldDehydrateQuery(query) && !(query.state.data instanceof Blob),
          // The queued changes: every offline-capable change still on its way, paused or not (an app that quit while one
          // was in flight sends it again; creates carry a client id and edits are absolute, so that is safe).
          shouldDehydrateMutation: (mutation) =>
            typeof mutation.meta?.offline === 'string' && mutation.state.status === 'pending',
        },
      }}
      onSuccess={() => restoreOutbox(client, userId)}
    >
      {children}
    </PersistQueryClientProvider>
  );
}
