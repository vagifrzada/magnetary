import type {
  AccountCreate,
  AccountPatch,
  AccountView,
  CryptoMoveCreate,
  DisplayCurrency,
  SetBalance,
} from '@magnetary/shared';
import { keepPreviousData, queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../../lib/api';
import { invalidateMoney, queryKeys } from '../../../lib/queries';
import { zoneDate } from '../../../lib/today';
import { queueable } from '../../../offline';
import { createTransferFn } from '../offline';

/** The accounts with the currency their `displayMinor` is in, so an old list never wears a new symbol. */
export type AccountsList = { currency: DisplayCurrency; accounts: AccountView[] };

export const accountsListQuery = (currency: DisplayCurrency) =>
  queryOptions({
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
  });

/**
 * Every account, archived ones too, each with its balance converted into the selected currency.
 * Without exchange rates the balances come in their own currencies only, rather than not at all.
 */
export function useAccountsList(currency: DisplayCurrency) {
  return useQuery({
    ...accountsListQuery(currency),
    // The balances roll over to the other currency instead of blanking.
    placeholderData: keepPreviousData,
  });
}

export function useCreateAccount() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: AccountCreate) => api<AccountView>('/api/money/accounts', { method: 'POST', body }),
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
      for (const queryKey of [['home'], queryKeys.accounts]) {
        void client.invalidateQueries({ queryKey });
      }
    },
  });
}

/**
 * Saves the edit sheet: the changed fields first, then a new balance, which the server books as the difference in
 * Unrecorded today. Everything that shows money reloads even after a failure, since the first step may have landed.
 */
export function useSaveAccount() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch, balance }: { id: string; patch: AccountPatch; balance: string | null }) => {
      if (Object.keys(patch).length > 0) {
        await api<AccountView>(`/api/money/accounts/${id}`, { method: 'PATCH', body: patch });
      }
      if (balance !== null) {
        const body: SetBalance = { balance, date: zoneDate() };
        await api<unknown>(`/api/money/accounts/${id}/set-balance`, { method: 'POST', body });
      }
    },
    onSettled: () => invalidateMoney(client),
  });
}

/**
 * Deletes an account with its transactions. A bill paid from it becomes unpaid and a bill that named it names none,
 * so the bill lists reload with the money.
 */
export function useDeleteAccount() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/api/money/accounts/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      invalidateMoney(client);
      for (const queryKey of [queryKeys.billsMonth, queryKeys.bill]) void client.invalidateQueries({ queryKey });
    },
  });
}

// The id, made when the sheet opens and sent again on a retry, lets the server save a move only once.
// It is optional in the shared contract; the web always sends one (`TransferWithId`, in `../offline`).
export type CryptoMoveWithId = CryptoMoveCreate & { id: string };

export function useTransfer() {
  const client = useQueryClient();
  return useMutation({
    ...queueable('money.createTransfer'),
    mutationFn: createTransferFn,
    onSuccess: () => invalidateMoney(client),
  });
}

export function useCryptoMove() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CryptoMoveWithId) => api<unknown>('/api/money/crypto-moves', { method: 'POST', body }),
    onSuccess: () => invalidateMoney(client),
  });
}
