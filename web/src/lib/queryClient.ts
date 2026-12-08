import { keepPreviousData, QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';

/** Previous data stays on screen while a query refetches, so numbers roll instead of blanking on a currency switch. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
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
}
