import type {
  AccountCreate,
  AccountView,
  CryptoMoveCreate,
  DisplayCurrency,
  SetBalance,
  TransferCreate,
} from '@board/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../../lib/api';
import { invalidateMoney, queryKeys } from '../../../lib/queries';

/** The accounts with the currency their `displayMinor` is in, so an old list never wears a new symbol. */
export type AccountsList = { currency: DisplayCurrency; accounts: AccountView[] };

/**
 * Every account, archived ones too, each with its balance converted into the selected currency.
 * Without exchange rates the balances come in their own currencies only, rather than not at all.
 */
export function useAccountsList(currency: DisplayCurrency) {
  return useQuery({
    queryKey: [...queryKeys.accounts, 'list', currency],
    queryFn: async (): Promise<AccountsList> => {
      try {
        return {
          currency,
          accounts: await api<AccountView[]>(`/api/money/accounts?all=1&currency=${currency}`),
        };
      } catch (error) {
        if (error instanceof ApiError && error.status === 503 && error.code === 'rates_missing') {
          return { currency, accounts: await api<AccountView[]>('/api/money/accounts?all=1') };
        }
        throw error;
      }
    },
    // The balances roll over to the other currency instead of blanking.
    placeholderData: keepPreviousData,
  });
}

export function useCreateAccount() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: AccountCreate) =>
      api<AccountView>('/api/money/accounts', { method: 'POST', body }),
    onSuccess: () => invalidateMoney(client),
  });
}

/** An archived account leaves the net worth and an unarchived one rejoins it, so the board reloads too. */
export function useArchiveAccount() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      api<AccountView>(`/api/money/accounts/${id}`, { method: 'PATCH', body: { archived } }),
    onSuccess: () => {
      for (const queryKey of [['board'], queryKeys.accounts]) {
        void client.invalidateQueries({ queryKey });
      }
    },
  });
}

export function useSetBalance(accountId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SetBalance) =>
      api<unknown>(`/api/money/accounts/${accountId}/set-balance`, { method: 'POST', body }),
    onSuccess: () => invalidateMoney(client),
  });
}

// The id, made when the sheet opens and sent again on a retry, lets the server save a move only once.
// It is optional in the shared contract; the web always sends one.
export type TransferWithId = TransferCreate & { id: string };
export type CryptoMoveWithId = CryptoMoveCreate & { id: string };

export function useTransfer() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: TransferWithId) => api<unknown>('/api/money/transfers', { method: 'POST', body }),
    onSuccess: () => invalidateMoney(client),
  });
}

export function useCryptoMove() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CryptoMoveWithId) =>
      api<unknown>('/api/money/crypto-moves', { method: 'POST', body }),
    onSuccess: () => invalidateMoney(client),
  });
}
