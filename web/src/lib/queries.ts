import type { DisplayCurrency } from '@board/shared';
import type { QueryClient, QueryKey } from '@tanstack/react-query';

export const queryKeys = {
  /** Home's one call. Its date is part of the key, so a new day never shows the old day's tiles. */
  home: (currency: DisplayCurrency, today: string) => ['home', currency, today] as const,
  day: (date: string) => ['day', date] as const,
  checklist: (month: string) => ['checklist', month] as const,
  accounts: ['accounts'] as const,
  /** Every account, archived ones too: it continues the accounts key, so a money change reloads it as well. */
  allAccounts: ['accounts', 'all'] as const,
  categories: ['categories'] as const,
  /** Every wallet list; its keys continue with the display currency. */
  wallets: ['wallets'] as const,
  /** One wallet's page; its keys continue with the display currency. */
  wallet: (id: string) => ['wallet', id] as const,
};

/**
 * Money moved: everything that shows an amount reloads, wherever it is on screen (Home, the
 * account balances, the transaction lists, the spending report and the net worth history).
 */
export function invalidateMoney(client: QueryClient): void {
  const keys = [['home'], queryKeys.accounts, ['transactions'], ['spending'], ['networth']];
  for (const queryKey of keys) void client.invalidateQueries({ queryKey });
}

/** Loads a list again once a mutation has settled. */
export function refresh(client: QueryClient, key: QueryKey): void {
  void client.invalidateQueries({ queryKey: key });
}

/** Shows a change in the cache at once and hands back what to restore if the request fails. */
export async function changeCache<T>(client: QueryClient, key: QueryKey, change: (data: T) => T) {
  await client.cancelQueries({ queryKey: key });
  const previous = client.getQueryData<T>(key);
  client.setQueryData<T>(key, (data) => (data === undefined ? data : change(data)));
  return { previous };
}
