import { and, eq } from 'drizzle-orm';
import { withTimeout } from '../../fetch';
import { forEachUser, mine } from '../scope';
import type { JobSpec, ModuleDeps } from '../types';
import { loadRateBook, syncRates } from './fx/store';
import { takeSnapshot } from './networth/snapshot';
import { fxRates, networthSnapshots } from './schema';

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

async function snapshotToday(deps: ModuleDeps): Promise<void> {
  const rates = await loadRateBook(deps.db);
  await forEachUser(deps, (scope) => takeSnapshot(scope, rates, scope.clock.today()), 'money/snapshot');
}

const SNAPSHOT_FROM_MINUTE = 23 * 60 + 55;

/** Snapshots the users whose own clock has reached 23:55 and who have none for their today yet. */
async function snapshotDue(deps: ModuleDeps): Promise<void> {
  let rates: ReturnType<typeof loadRateBook> | undefined;
  await forEachUser(
    deps,
    async (scope) => {
      if (scope.clock.minuteOfDay() < SNAPSHOT_FROM_MINUTE) return;
      const date = scope.clock.today();
      const [done] = await scope.db
        .select({ date: networthSnapshots.date })
        .from(networthSnapshots)
        .where(and(mine(networthSnapshots, scope), eq(networthSnapshots.date, date)));
      if (done) return;
      rates ??= loadRateBook(deps.db);
      await takeSnapshot(scope, await rates, date);
    },
    'money/snapshot',
  );
}

/**
 * The rates sync runs at 10:15 and once at start when today has no rate row. The retry covers a first run that started
 * offline: every 5 minutes it syncs while no rate row exists at all, and is a cheap no-op once one does. The net worth
 * snapshot checks every 5 minutes which users' own clocks have reached 23:55 without a snapshot for their today, and
 * runs for every user once at start.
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
  { name: 'snapshot', cron: '*/5 * * * *', run: snapshotDue, atStart: snapshotToday },
];
