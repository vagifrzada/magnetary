import type {
  AccountCreate,
  AccountView,
  CryptoMoveCreate,
  DisplayCurrency,
  SetBalance,
  TransferCreate,
} from '@board/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/queries';

/** The accounts with the currency their `displayMinor` is in, so an old list never wears a new symbol. */
export type AccountsList = { currency: DisplayCurrency; accounts: AccountView[] };

/** Every account, archived ones too, each with its balance converted into the selected currency. */
export function useAccountsList(currency: DisplayCurrency) {
  return useQuery({
    queryKey: [...queryKeys.accounts, 'list', currency],
    queryFn: async (): Promise<AccountsList> => ({
      currency,
      accounts: await api<AccountView[]>(`/api/accounts?all=1&currency=${currency}`),
    }),
    // The balances roll over to the other currency instead of blanking.
    placeholderData: keepPreviousData,
  });
}

/** Changing money moves the net worth, the account balances and the transaction lists. */
function useRefreshMoney() {
  const client = useQueryClient();
  return () => {
    for (const queryKey of [['board'], queryKeys.accounts, ['transactions']]) {
      void client.invalidateQueries({ queryKey });
    }
  };
}

export function useCreateAccount() {
  const refreshMoney = useRefreshMoney();
  return useMutation({
    mutationFn: (body: AccountCreate) =>
      api<AccountView>('/api/accounts', { method: 'POST', body }),
    onSuccess: refreshMoney,
  });
}

/** An archived account leaves the net worth and an unarchived one rejoins it, so the board reloads too. */
export function useArchiveAccount() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      api<AccountView>(`/api/accounts/${id}`, { method: 'PATCH', body: { archived } }),
    onSuccess: () => {
      for (const queryKey of [['board'], queryKeys.accounts]) {
        void client.invalidateQueries({ queryKey });
      }
    },
  });
}

export function useSetBalance(accountId: string) {
  const refreshMoney = useRefreshMoney();
  return useMutation({
    mutationFn: (body: SetBalance) =>
      api<unknown>(`/api/accounts/${accountId}/set-balance`, { method: 'POST', body }),
    onSuccess: refreshMoney,
  });
}

export function useTransfer() {
  const refreshMoney = useRefreshMoney();
  return useMutation({
    mutationFn: (body: TransferCreate) => api<unknown>('/api/transfers', { method: 'POST', body }),
    onSuccess: refreshMoney,
  });
}

export function useCryptoMove() {
  const refreshMoney = useRefreshMoney();
  return useMutation({
    mutationFn: (body: CryptoMoveCreate) =>
      api<unknown>('/api/crypto-moves', { method: 'POST', body }),
    onSuccess: refreshMoney,
  });
}
