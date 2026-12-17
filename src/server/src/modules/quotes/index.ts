import { QUOTES_TILES, type QuoteTile } from '@magnetary/shared';
import { desc, lte } from 'drizzle-orm';
import type { ServerModule, TileProvider } from '../types';
import { QUOTES_JOBS } from './jobs';
import { dailyQuotes } from './schema';

/**
 * Today's quote from the database, else the most recent one (yesterday's while today's is on its way), else none.
 * It never calls ZenQuotes: the jobs do.
 */
export const quoteTodayTile: TileProvider<QuoteTile> = {
  id: QUOTES_TILES.today,
  async load({ db }, { today }) {
    const [row] = await db
      .select({ text: dailyQuotes.text, author: dailyQuotes.author })
      .from(dailyQuotes)
      .where(lte(dailyQuotes.day, today))
      .orderBy(desc(dailyQuotes.day))
      .limit(1);
    return { quote: row ?? null };
  },
};

export const quotesModule: ServerModule = { id: 'quotes', jobs: QUOTES_JOBS, tiles: [quoteTodayTile] };
