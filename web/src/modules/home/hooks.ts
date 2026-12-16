import type { DisplayCurrency, HomeView } from '@magnetary/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/queries';

/**
 * Home's tiles for the date `today` in the app’s time zone, with every amount in `currency`. The numbers roll from one currency's
 * answer to the other instead of blanking, but only within the same day: another day's tiles never stand in for
 * today's.
 */
export function useHome(currency: DisplayCurrency, today: string) {
  return useQuery({
    queryKey: queryKeys.home(currency, today),
    queryFn: () => api<HomeView>(`/api/home?currency=${currency}`),
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[2] === today ? previous : undefined),
  });
}
