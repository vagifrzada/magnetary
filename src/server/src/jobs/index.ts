import cron from 'node-cron';
import type { ModuleDeps } from '../modules/types';

export type Schedule = (
  expression: string,
  fn: () => Promise<void>,
  options: { timezone: string },
) => { stop: () => unknown } | void;

/** Runs `job`; a failure is logged with `label` and never rejects. */
async function logged(label: string, job: () => Promise<void>): Promise<void> {
  try {
    await job();
  } catch (error) {
    console.error(`[jobs] ${label} failed:`, error);
  }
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
