import type {
  DisplayCurrency,
  TokenModePut,
  WalletCreate,
  WalletDetailView,
  WalletInsightsView,
  WalletPatch,
  WalletsView,
  WalletView,
} from '@magnetary/shared';
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { api } from '../../lib/api';
import { useCurrency } from '../../lib/currency';
import { queryKeys } from '../../lib/queries';

/** How often a wallet that is still syncing is asked about again. */
const POLL_MS = 2000;

/** The wallets and their total with the currency their money is in, so an old list never wears a new symbol. */
export type WalletsList = WalletsView & { currency: DisplayCurrency };
export type WalletDetail = WalletDetailView & { currency: DisplayCurrency };

/** An archived wallet is never synced, so it never counts as waiting, whatever its chains say. */
function isSyncing(wallet: WalletView): boolean {
  return !wallet.archived && wallet.chains.some((chain) => chain.status === 'queued' || chain.status === 'syncing');
}

/** Once the last wallet has finished syncing, what it found changes the net worth, so Home reloads. */
function useReloadHomeWhenSyncDone(syncing: boolean | undefined, client: QueryClient): void {
  const wasSyncing = useRef(false);
  useEffect(() => {
    if (wasSyncing.current && syncing === false) void client.invalidateQueries({ queryKey: ['home'] });
    wasSyncing.current = syncing === true;
  }, [syncing, client]);
}

export const walletsQuery = (currency: DisplayCurrency) =>
  queryOptions({
    queryKey: [...queryKeys.wallets, currency],
    queryFn: async (): Promise<WalletsList> => ({
      currency,
      ...(await api<WalletsView>(`/api/crypto/wallets?currency=${currency}`)),
    }),
  });

/**
 * Every wallet, archived ones too, with its money in the selected currency. While any chain is queued or
 * syncing the list is asked again every 2 seconds; when the last one is done Home reloads.
 */
export function useWallets({ enabled = true }: { enabled?: boolean } = {}) {
  const { currency } = useCurrency();
  const client = useQueryClient();
  const query = useQuery({
    ...walletsQuery(currency),
    enabled,
    // The values roll over to the other currency instead of blanking.
    placeholderData: keepPreviousData,
    refetchInterval: (state) => (state.state.data?.wallets.some(isSyncing) ? POLL_MS : false),
  });
  useReloadHomeWhenSyncDone(query.data?.wallets.some(isSyncing), client);
  return query;
}

export const walletQuery = (id: string, currency: DisplayCurrency) =>
  queryOptions({
    queryKey: [...queryKeys.wallet(id), currency],
    queryFn: async (): Promise<WalletDetail> => ({
      currency,
      ...(await api<WalletDetailView>(`/api/crypto/wallets/${id}?currency=${currency}`)),
    }),
  });

/**
 * One wallet with its tokens, polled while it syncs like the list. The previous answer stays up while the other
 * currency loads, never while another wallet does: its name and Archive button would sit on the wrong page.
 */
export function useWallet(id: string) {
  const { currency } = useCurrency();
  const client = useQueryClient();
  const query = useQuery({
    ...walletQuery(id, currency),
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[1] === id ? previous : undefined),
    refetchInterval: (state) => (state.state.data && isSyncing(state.state.data.wallet) ? POLL_MS : false),
  });
  useReloadHomeWhenSyncDone(query.data && isSyncing(query.data.wallet), client);
  return query;
}

export type WalletInsights = WalletInsightsView & { currency: DisplayCurrency };

/**
 * One wallet's results by token, worth over time, money by month and latest transfers, in the selected currency. It is
 * asked again once a sync of the wallet ends, since that brings new transfers.
 */
export function useWalletInsights(id: string, syncing: boolean) {
  const { currency } = useCurrency();
  const query = useQuery({
    queryKey: [...queryKeys.wallet(id), 'insights', currency],
    queryFn: async (): Promise<WalletInsights> => ({
      currency,
      ...(await api<WalletInsightsView>(`/api/crypto/wallets/${id}/insights?currency=${currency}`, {
        timeoutMs: null,
      })),
    }),
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[1] === id ? previous : undefined),
  });
  const wasSyncing = useRef(syncing);
  const { refetch } = query;
  useEffect(() => {
    if (wasSyncing.current && !syncing) void refetch();
    wasSyncing.current = syncing;
  }, [syncing, refetch]);
  return query;
}

/** A wallet's value moves the net worth, and a change on one page shows on the other, so all three reload. */
function reloadWallets(client: QueryClient): void {
  for (const queryKey of [queryKeys.wallets, ['wallet'], ['home']]) {
    void client.invalidateQueries({ queryKey });
  }
}

export function useAddWallet() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: WalletCreate) => api<WalletView>('/api/crypto/wallets', { method: 'POST', body }),
    onSuccess: () => reloadWallets(client),
  });
}

export function useRefreshWallet() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<WalletView>(`/api/crypto/wallets/${id}/refresh`, { method: 'POST' }),
    onSuccess: () => reloadWallets(client),
  });
}

/**
 * Refreshes every wallet that is not archived at once. The answer shows them queued straight away, which starts the
 * list polling until they are done.
 */
export function useRefreshAllWallets() {
  const client = useQueryClient();
  const { currency } = useCurrency();
  return useMutation({
    mutationFn: () => api<WalletsView>(`/api/crypto/wallets/refresh?currency=${currency}`, { method: 'POST' }),
    onSuccess: (view) => {
      client.setQueryData<WalletsList>([...queryKeys.wallets, currency], { ...view, currency });
      reloadWallets(client);
    },
  });
}

/** Whether any wallet in the list is still waiting for its sync or running it. */
export function anySyncing(wallets: WalletView[] | undefined): boolean {
  return wallets?.some(isSyncing) ?? false;
}

/** Renames, archives or unarchives a wallet. */
export function usePatchWallet() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: WalletPatch }) =>
      api<WalletView>(`/api/crypto/wallets/${id}`, { method: 'PATCH', body: patch }),
    onSuccess: () => reloadWallets(client),
  });
}

/**
 * Deletes a wallet. Only the list and Home reload: the wallet's own page is being left, and asking for it again would
 * only answer 404.
 */
export function useDeleteWallet() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/api/crypto/wallets/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      for (const queryKey of [queryKeys.wallets, ['home']]) void client.invalidateQueries({ queryKey });
    },
  });
}

/** Hides a token from every wallet, or shows it again. */
export function useTokenMode() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: TokenModePut) => api<void>('/api/crypto/token-modes', { method: 'PUT', body }),
    onSuccess: () => reloadWallets(client),
  });
}
