import { beforeEach, describe, expect, it } from 'vitest';
import { fixedClock, type FixedClock } from '../src/clock';
import type { AppDeps } from '../src/app';
import { startModuleJobs } from '../src/jobs';
import { expensesModule } from '../src/modules/expenses';
import { moduleDepsOf } from '../src/modules/runtime';
import { storedRows } from './expenses-helpers';
import { resetDb, seedAll, TEST_TODAY, testDeps } from './helpers';

type Schedule = NonNullable<Parameters<typeof startModuleJobs>[1]['schedule']>;

const DAY = 24 * 60 * 60 * 1000;

let clock: FixedClock;
let deps: AppDeps;

beforeEach(async () => {
  clock = fixedClock(TEST_TODAY);
  deps = await testDeps({ clock });
  await resetDb(deps.db);
  await seedAll();
});

describe('the expenses module jobs', () => {
  it('registers ensure this month at 00:05 on the 1st in the time zone', async () => {
    const registered: { expression: string; options: { timezone: string } }[] = [];
    const schedule: Schedule = (expression, _fn, options) => {
      registered.push({ expression, options });
    };
    await startModuleJobs(moduleDepsOf(deps, [expensesModule]), { timezone: 'Asia/Baku', schedule });
    expect(registered).toEqual([{ expression: '5 0 1 * *', options: { timezone: 'Asia/Baku' } }]);
  });

  it('stores the new month’s list when it runs and at start, once', async () => {
    clock.advance(24 * DAY);
    expect(clock.today()).toBe('2027-01-01');
    expect(await storedRows(deps.db, '2027-01')).toHaveLength(0);

    const job = expensesModule.jobs![0]!;
    const moduleDeps = moduleDepsOf(deps, [expensesModule]);
    await job.run(moduleDeps);
    await job.atStart!(moduleDeps);
    expect((await storedRows(deps.db, '2027-01')).map((row) => row.name)).toEqual(['Claude', 'Spotify']);
  });
});
