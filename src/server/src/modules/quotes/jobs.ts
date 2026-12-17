import { eq } from 'drizzle-orm';
import type { JobSpec, ModuleDeps } from '../types';
import { dailyQuotes } from './schema';
import { fetchQuoteOfTheDay } from './zenquotes';

async function hasQuote({ db }: ModuleDeps, day: string): Promise<boolean> {
  const rows = await db.select({ day: dailyQuotes.day }).from(dailyQuotes).where(eq(dailyQuotes.day, day)).limit(1);
  return rows.length > 0;
}

async function fetchTodaysQuote(deps: ModuleDeps): Promise<void> {
  const day = deps.clock.today();
  const { text, author } = await fetchQuoteOfTheDay(deps.fetchImpl);
  await deps.db.insert(dailyQuotes).values({ day, text, author }).onConflictDoNothing({ target: dailyQuotes.day });
  console.log(`[jobs] quote for ${day} stored`);
}

/** Calls ZenQuotes only while today has no row, so a day costs a handful of calls at most. */
async function fetchTodaysQuoteIfMissing(deps: ModuleDeps): Promise<void> {
  if (!(await hasQuote(deps, deps.clock.today()))) await fetchTodaysQuote(deps);
}

/**
 * The quote is fetched at 00:05 and once at start when today has no row. The retry runs every 30 minutes and is a
 * cheap no-op once today has its quote.
 */
export const QUOTES_JOBS: readonly JobSpec[] = [
  { name: 'quote fetch', cron: '5 0 * * *', run: fetchTodaysQuote, atStart: fetchTodaysQuoteIfMissing },
  { name: 'quote retry', cron: '*/30 * * * *', run: fetchTodaysQuoteIfMissing },
];
