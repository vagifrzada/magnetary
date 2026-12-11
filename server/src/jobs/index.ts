import { and, eq, inArray, or } from 'drizzle-orm';
import cron from 'node-cron';
import type { AppDeps } from '../app';
import { activeAccountViews } from '../board/service';
import { netWorth } from '../board/compute';
import type { PriceClient } from '../crypto/prices';
import { refreshPrices, type SyncQueue } from '../crypto/sync';
import type { Db } from '../db/client';
import { accounts, fxRates, networthSnapshots, walletChains } from '../db/schema';
import type { RateBook } from '../fx/ratebook';
import { loadRateBook, syncRates } from '../fx/store';
import type { ModuleDeps } from '../modules/types';
import { cryptoUsdMinor } from '../wallets/service';

const DEFAULT_TIMEZONE = 'Asia/Baku';
const FETCH_TIMEOUT_MS = 10_000;
const RATES_RETRY = '*/5 * * * *';

export type Schedule = (
  expression: string,
  fn: () => Promise<void>,
  options: { timezone: string },
) => { stop: () => unknown } | void;

/** `fetchImpl` that gives up on any request still unanswered after `ms`, so a hung upstream can't stall a job. */
export function withTimeout(fetchImpl: typeof fetch, ms: number = FETCH_TIMEOUT_MS): typeof fetch {
  return (input, init) => fetchImpl(input, { ...init, signal: AbortSignal.timeout(ms) });
}

/** Stores today's net worth in USD: non-archived bank and cash accounts plus the wallets' crypto. A second call the same day overwrites. */
export async function takeSnapshot(db: Db, rates: RateBook, today: string): Promise<void> {
  const crypto = await cryptoUsdMinor(db);
  const { totalMinor, banksMinor } = netWorth(await activeAccountViews(db), rates, 'USD', today, crypto);
  const values = { totalUsdMinor: totalMinor, banksUsdMinor: banksMinor, cryptoUsdMinor: crypto };
  await db
    .insert(networthSnapshots)
    .values({ date: today, ...values })
    .onConflictDoUpdate({ target: networthSnapshots.date, set: values });
}

/** Runs `job`; a failure is logged with `label` and never rejects. */
async function logged(label: string, job: () => Promise<void>): Promise<void> {
  try {
    await job();
  } catch (error) {
    console.error(`[jobs] ${label} failed:`, error);
  }
}

/** Wallets whose history is not fully loaded or whose last run was cut short, so a restart picks them up again. */
async function unfinishedWalletIds(db: Db): Promise<string[]> {
  const rows = await db
    .selectDistinct({ id: walletChains.walletId })
    .from(walletChains)
    .innerJoin(accounts, eq(accounts.id, walletChains.walletId))
    .where(
      and(
        eq(accounts.archived, false),
        or(eq(walletChains.historyDone, false), inArray(walletChains.status, ['queued', 'syncing'])),
      ),
    );
  return rows.map(({ id }) => id);
}

/**
 * Registers the daily jobs (rates 10:15, snapshot 23:55, in `timezone`) and runs both once now: the rates only
 * when there is no row for today yet. While there is no rate row at all (a first run that started offline), the
 * rates sync is also retried every 5 minutes until it succeeds. With `options.crypto` it also registers the wallet
 * sync (every six hours) and the hourly price refresh, and queues the wallets that did not finish before the last
 * restart. A failing job (or its startup run) is logged and never crashes the server.
 * Only a failure to register the schedules (for example an invalid time zone) rejects, so the caller must catch it.
 */
export async function startJobs(
  deps: AppDeps,
  schedule: Schedule = cron.schedule,
  options: {
    timezone?: string;
    fetchTimeoutMs?: number;
    crypto?: { queue: Pick<SyncQueue, 'enqueue' | 'enqueueAll'>; prices: PriceClient };
  } = {},
): Promise<void> {
  const { db, clock } = deps;
  const { timezone = DEFAULT_TIMEZONE, fetchTimeoutMs = FETCH_TIMEOUT_MS, crypto } = options;
  const fetchImpl = withTimeout(deps.fetchImpl, fetchTimeoutMs);

  const syncToday = async () => {
    const today = clock.today();
    const { date, source } = await syncRates(db, today, fetchImpl);
    console.log(`[jobs] rates for ${today} synced from ${source} (bulletin of ${date})`);
  };
  const snapshotToday = async () => takeSnapshot(db, await loadRateBook(db), clock.today());

  schedule('15 10 * * *', () => logged('rates sync', syncToday), { timezone });
  schedule('55 23 * * *', () => logged('snapshot', snapshotToday), { timezone });

  await logged('rates sync', async () => {
    const [stored] = await db.select({ date: fxRates.date }).from(fxRates).where(eq(fxRates.date, clock.today())).limit(1);
    if (!stored) await syncToday();
  });
  await logged('snapshot', snapshotToday);

  const hasRates = async () => (await db.select({ date: fxRates.date }).from(fxRates).limit(1)).length > 0;
  await logged('rates retry setup', async () => {
    if (await hasRates()) return;
    const retry: ReturnType<Schedule> = schedule(
      RATES_RETRY,
      () =>
        logged('rates retry', async () => {
          if (await hasRates()) {
            retry?.stop();
            return;
          }
          await syncToday();
        }),
      { timezone },
    );
  });

  if (!crypto) return;
  const { queue, prices } = crypto;
  schedule('0 */6 * * *', () => logged('wallet sync', async () => queue.enqueueAll()), { timezone });
  schedule('7 * * * *', () => logged('price refresh', () => refreshPrices(db, prices)), { timezone });
  await logged('wallet sync resume', async () => {
    for (const id of await unfinishedWalletIds(db)) queue.enqueue(id);
  });
}

/**
 * Registers every module's jobs in `options.timezone`, then runs each job's `atStart` once, in registry and array order.
 * A failing run or `atStart` is logged as `[jobs] <module>/<name> failed:` and never rejects. Only a `schedule` that
 * throws (for example for an invalid time zone) rejects, so the caller must catch it.
 */
export async function startModuleJobs(
  deps: ModuleDeps,
  options: { timezone: string; schedule?: Schedule },
): Promise<void> {
  const { timezone, schedule = cron.schedule } = options;
  const jobs = deps.modules.flatMap((module) =>
    (module.jobs ?? []).map((job) => ({ job, label: `${module.id}/${job.name}` })),
  );
  for (const { job, label } of jobs) {
    schedule(job.cron, () => logged(label, () => job.run(deps)), { timezone });
  }
  for (const { job, label } of jobs) {
    await logged(label, async () => job.atStart?.(deps));
  }
}
