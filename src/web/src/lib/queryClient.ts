import { keepPreviousData, QueryClient } from '@tanstack/react-query';
import { attachOutbox } from '../offline/outbox';
import { offlineEnabled } from '../offline';
import { ApiError } from './api';

/** Previous data stays on screen while a query refetches, so numbers roll instead of blanking on a currency switch. */
export function createQueryClient(): QueryClient {
  const offline = offlineEnabled();
  const client = new QueryClient({
    defaultOptions: {
      // Offline mode keeps what it loaded for as long as the saved copy lives, or nothing would be left to open on (it
      // is never collected from memory: 30 days is past the longest timer a browser accepts). A change that can't be
      // queued must not wait for a connection: it fails at once with its own "Couldn’t …" message.
      ...(offline && { mutations: { networkMode: 'always' as const } }),
      queries: {
        ...(offline && { gcTime: Infinity }),
        placeholderData: keepPreviousData,
        // A 4xx will answer the same way again, so only network and server failures are retried.
        // So will a missing rate book: it stays until the rates are loaded, and retries would only delay the message.
        retry: (failureCount, error) =>
          failureCount < 2 &&
          !(error instanceof ApiError && error.status >= 400 && error.status < 500) &&
          !(error instanceof ApiError && error.code === 'rates_missing'),
      },
    },
  });
  if (offline) attachOutbox(client);
  return client;
}
