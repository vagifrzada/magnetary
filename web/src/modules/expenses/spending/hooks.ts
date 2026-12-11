import type { DisplayCurrency, SpendingView } from '@board/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../../lib/api';

/** The months the report asks for. The 6-month chart shows the latest six, so one request serves both. */
export const SPENDING_MONTHS = 12;

/** Each answer carries its currency, so the old amounts keep their own symbol while a switch reloads. */
export type SpendingData = SpendingView & { currency: DisplayCurrency };

export function useSpending(currency: DisplayCurrency) {
  return useQuery({
    queryKey: ['spending', currency, SPENDING_MONTHS] as const,
    queryFn: async (): Promise<SpendingData> => ({
      ...(await api<SpendingView>(`/api/expenses/spending?currency=${currency}&months=${SPENDING_MONTHS}`)),
      currency,
    }),
  });
}
