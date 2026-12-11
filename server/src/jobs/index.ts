import { and, eq, inArray, or } from 'drizzle-orm';
import cron from 'node-cron';
import type { AppDeps } from '../app';
import type { PriceClient } from '../crypto/prices';
import { refreshPrices, type SyncQueue } from '../crypto/sync';
import type { Db } from '../db/client';
import { accounts, walletChains } from '../db/schema';
import type { ModuleDeps } from '../modules/types';

const DEFAULT_TIMEZONE = 'Asia/Baku';
const FETCH_TIMEOUT_MS = 10_000;

export type Schedule = (
  expression: string,
  fn: () => Promise<void>,
  options: { timezone: string },
) => { stop: () => unknown } | void;

/** `fetchImpl` that gives up on any request still unanswered after `ms`, so a hung upstream can't stall a job. */
export function withTimeout(fetchImpl: typeof fetch, ms: number = FETCH_TIMEOUT_MS): typeof fetch {
  return (input, init) => fetchImpl(input, { ...init, signal: AbortSignal.timeout(ms) });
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
 * Registers the wallet sync (every six hours, in `timezone`) and the hourly price refresh, and queues the wallets that
 * did not finish before the last restart. A failing job (or the restart queueing) is logged and never crashes the
 * server. Only a failure to register the schedules (for example an invalid time zone) rejects, so the caller must catch
 * it. The money module's jobs run through `startModuleJobs`.
 */
export async function startJobs(
  deps: AppDeps,
  schedule: Schedule = cron.schedule,
  options: {
    timezone?: string;
    crypto: { queue: Pick<SyncQueue, 'enqueue' | 'enqueueAll'>; prices: PriceClient };
  },
): Promise<void> {
  const { db } = deps;
  const { timezone = DEFAULT_TIMEZONE, crypto } = options;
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
