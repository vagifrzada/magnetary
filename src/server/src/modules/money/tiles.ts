import { addDays, lastDayOfMonth, monthOf, MONEY_TILES, type NetWorthTile } from '@magnetary/shared';
import { and, desc, gte, lte } from 'drizzle-orm';
import { cryptoUsdMinor } from '../crypto/public';
import { mine } from '../scope';
import type { TileProvider } from '../types';
import { activeAccountViews } from './accounts/service';
import { loadRateBook } from './fx/store';
import { netWorth } from './networth/compute';
import { networthHistory } from './networth/history';
import { networthSnapshots } from './schema';

/** How many days the line reaches back, today included. */
const LINE_DAYS = 30;

const netWorthTile: TileProvider<NetWorthTile> = {
  id: MONEY_TILES.netWorth,
  async load({ db }, { today, currency, scope }) {
    const rates = await loadRateBook(db);
    const worth = netWorth(await activeAccountViews(scope), rates, currency, today, await cryptoUsdMinor(scope));

    // The latest snapshot of the previous month (the last day's 23:55 run may have been missed), valued in the
    // display currency at its own date.
    const previousMonth = monthOf(addDays(`${monthOf(today)}-01`, -1));
    const [snapshot] = await db
      .select()
      .from(networthSnapshots)
      .where(
        and(
          mine(networthSnapshots, scope),
          gte(networthSnapshots.date, `${previousMonth}-01`),
          lte(networthSnapshots.date, `${previousMonth}-${lastDayOfMonth(previousMonth)}`),
        ),
      )
      .orderBy(desc(networthSnapshots.date))
      .limit(1);
    const snapshotMinor = snapshot ? rates.convert(snapshot.totalUsdMinor, 'USD', currency, snapshot.date) : null;
    const changeMonthMinor = snapshotMinor === null ? null : worth.totalMinor - snapshotMinor;

    // Today's stored snapshot (if the nightly job ran already) gives way to the live total.
    const history = (await networthHistory(scope, today, currency, LINE_DAYS)).filter((point) => point.date !== today);

    return {
      ...worth,
      changeMonthMinor,
      changeMonthPct:
        changeMonthMinor !== null && snapshotMinor !== null && snapshotMinor > 0
          ? changeMonthMinor / snapshotMinor
          : null,
      line: [...history, { date: today, totalMinor: worth.totalMinor }],
    };
  },
};

export const MONEY_TILE_PROVIDERS: readonly TileProvider[] = [netWorthTile];
