import type { DisplayCurrency, HomeView } from '@magnetary/shared';
import { queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/queries';
import { useServerDown } from '../../offline';
import { tileSpecs, useModules } from '../context';
import type { TileSpec } from '../types';

export const homeQuery = (currency: DisplayCurrency, today: string) =>
  queryOptions({
    queryKey: queryKeys.home(currency, today),
    queryFn: () => api<HomeView>(`/api/home?currency=${currency}`),
  });

/**
 * Home's tiles for the date `today` in the app’s time zone, with every amount in `currency`. The numbers roll from one currency's
 * answer to the other instead of blanking, but only within the same day: another day's tiles never stand in for
 * today's. While the server can't be reached, `savedAt` says when what is shown was loaded, and a day with nothing saved
 * shows the last Home there is.
 */
export function useHome(currency: DisplayCurrency, today: string) {
  const client = useQueryClient();
  const specs = tileSpecs(useModules());
  const down = useServerDown();
  const home = useQuery({
    ...homeQuery(currency, today),
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[2] === today ? previous : undefined),
  });
  if (!down) return { ...home, savedAt: null };
  if (home.data !== undefined) return { ...home, savedAt: home.dataUpdatedAt || null };
  const last = lastHome(client, currency, specs);
  return { ...home, data: last?.view, savedAt: last?.savedAt ?? null };
}

/** The newest saved Home in this currency, without the tiles that are only true on their own day. */
function lastHome(client: QueryClient, currency: DisplayCurrency, specs: readonly TileSpec[]) {
  const [newest] = client
    .getQueryCache()
    .findAll({ queryKey: ['home', currency] })
    .filter((query) => query.state.data !== undefined)
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt);
  if (!newest) return undefined;
  const view = newest.state.data as HomeView;
  const sameDay = new Set(specs.filter((spec) => spec.sameDay).map((spec) => spec.id));
  const tiles = Object.fromEntries(Object.entries(view.tiles).filter(([id]) => !sameDay.has(id)));
  return { view: { ...view, tiles } as HomeView, savedAt: newest.state.dataUpdatedAt };
}
