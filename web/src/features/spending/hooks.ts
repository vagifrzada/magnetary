import type { DisplayCurrency, NetworthPoint, SpendingView } from '@board/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';

/** The months the report asks for. The 6-month chart shows the latest six, so one request serves both. */
export const SPENDING_MONTHS = 12;
export const NETWORTH_DAYS = 365;

/** Each answer carries its currency, so the old amounts keep their own symbol while a switch reloads. */
export type SpendingData = SpendingView & { currency: DisplayCurrency };
export type NetworthData = { currency: DisplayCurrency; points: NetworthPoint[] };

export const spendingKeys = {
  spending: (currency: DisplayCurrency) => ['spending', currency, SPENDING_MONTHS] as const,
  networth: (currency: DisplayCurrency) => ['networth', currency, NETWORTH_DAYS] as const,
};

export function useSpending(currency: DisplayCurrency) {
  return useQuery({
    queryKey: spendingKeys.spending(currency),
    queryFn: async (): Promise<SpendingData> => ({
      ...(await api<SpendingView>(`/api/expenses/spending?currency=${currency}&months=${SPENDING_MONTHS}`)),
      currency,
    }),
  });
}

export function useNetworth(currency: DisplayCurrency) {
  return useQuery({
    queryKey: spendingKeys.networth(currency),
    queryFn: async (): Promise<NetworthData> => ({
      currency,
      points: await api<NetworthPoint[]>(
        `/api/money/networth?currency=${currency}&days=${NETWORTH_DAYS}`,
      ),
    }),
  });
}
