import type { DisplayCurrency } from '@magnetary/shared';
import { hashKey, type QueryClient, type QueryKey } from '@tanstack/react-query';

export const queryKeys = {
  /** Home's one call. Its date is part of the key, so a new day never shows the old day's tiles. */
  home: (currency: DisplayCurrency, today: string) => ['home', currency, today] as const,
  day: (date: string) => ['day', date] as const,
  accounts: ['accounts'] as const,
  /** Every account, archived ones too: it continues the accounts key, so a money change reloads it as well. */
  allAccounts: ['accounts', 'all'] as const,
  categories: ['categories'] as const,
  /** The user's tags, with how many rows carry each. */
  tags: ['tags'] as const,
  /** Every wallet list; its keys continue with the display currency. */
  wallets: ['wallets'] as const,
  /** One wallet's page; its keys continue with the display currency. */
  wallet: (id: string) => ['wallet', id] as const,
  /** Every month's bill list (expenses' keys continue with the month). A bill's payment is a transaction too. */
  billsMonth: ['bills-month'] as const,
  /** Every bill's page with its payments (expenses' keys continue with the bill's id). */
  bill: ['bill'] as const,
  /** Every month's analytics (expenses' keys continue with the month); money, categories and limits all change it. */
  analytics: ['analytics'] as const,
};

/**
 * Money moved: everything that shows an amount reloads, wherever it is on screen (Home, the account balances, the
 * transaction lists, the analytics and how often each tag is used).
 */
export function invalidateMoney(client: QueryClient): void {
  const keys = [['home'], queryKeys.accounts, ['transactions'], queryKeys.analytics, queryKeys.tags];
  for (const queryKey of keys) void client.invalidateQueries({ queryKey });
}

/** Loads a list again once a mutation has settled. */
export function refresh(client: QueryClient, key: QueryKey): void {
  void client.invalidateQueries({ queryKey: key });
}

const lastChecks = new WeakMap<QueryClient, Map<string, ReturnType<typeof setTimeout>>>();

/**
 * Runs `then` once no mutation under `mutationKey` is pending; call it from `onSettled`. The check waits for a timer,
 * so every mutation that settled alongside this one has left the pending count by then whatever the order of their
 * microtasks, and a newer check for the same key replaces a waiting one, so mutations that settle together run `then`
 * once.
 */
export function afterLastMutation(client: QueryClient, mutationKey: QueryKey, then: () => void): void {
  const checks = lastChecks.get(client) ?? new Map<string, ReturnType<typeof setTimeout>>();
  lastChecks.set(client, checks);
  const id = hashKey(mutationKey);
  clearTimeout(checks.get(id));
  checks.set(
    id,
    setTimeout(() => {
      checks.delete(id);
      if (client.isMutating({ mutationKey }) === 0) then();
    }, 0),
  );
}

/** Shows a change in the cache at once and hands back what to restore if the request fails. */
export async function changeCache<T>(client: QueryClient, key: QueryKey, change: (data: T) => T) {
  await client.cancelQueries({ queryKey: key });
  const previous = client.getQueryData<T>(key);
  client.setQueryData<T>(key, (data) => (data === undefined ? data : change(data)));
  return { previous };
}
