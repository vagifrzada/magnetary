import { eq } from 'drizzle-orm';
import { withTimeout } from '../../fetch';
import type { JobSpec, ModuleDeps } from '../types';
import { loadRateBook, syncRates } from './fx/store';
import { takeSnapshot } from './networth/snapshot';
import { fxRates } from './schema';

const RATES_FETCH_TIMEOUT_MS = 10_000;

async function syncTodaysRates({ db, clock, fetchImpl }: ModuleDeps): Promise<void> {
  const today = clock.today();
  const { date, source } = await syncRates(db, today, withTimeout(fetchImpl, RATES_FETCH_TIMEOUT_MS));
  console.log(`[jobs] rates for ${today} synced from ${source} (bulletin of ${date})`);
}

/** Whether a rate row exists for `date`, or for any date when none is given. */
async function hasRates({ db }: ModuleDeps, date?: string): Promise<boolean> {
  const rows = await db
    .select({ date: fxRates.date })
    .from(fxRates)
    .where(date === undefined ? undefined : eq(fxRates.date, date))
    .limit(1);
  return rows.length > 0;
}

async function snapshotToday({ db, clock }: ModuleDeps): Promise<void> {
  await takeSnapshot(db, await loadRateBook(db), clock.today());
}

/**
 * The rates sync runs at 10:15 and once at start when today has no rate row. The retry covers a first run that started
 * offline: every 5 minutes it syncs while no rate row exists at all, and is a cheap no-op once one does. The net worth
 * snapshot runs at 23:55 and once at start.
 */
export const MONEY_JOBS: readonly JobSpec[] = [
  {
    name: 'rates sync',
    cron: '15 10 * * *',
    run: syncTodaysRates,
    atStart: async (deps) => {
      if (!(await hasRates(deps, deps.clock.today()))) await syncTodaysRates(deps);
    },
  },
  {
    name: 'rates retry',
    cron: '*/5 * * * *',
    run: async (deps) => {
      if (!(await hasRates(deps))) await syncTodaysRates(deps);
    },
  },
  { name: 'snapshot', cron: '55 23 * * *', run: snapshotToday, atStart: snapshotToday },
];
