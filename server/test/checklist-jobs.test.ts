import { beforeEach, describe, expect, it } from 'vitest';
import { createApp, type AppDeps } from '../src/app';
import { fixedClock, type FixedClock } from '../src/clock';
import { startModuleJobs } from '../src/jobs';
import { checklistModule } from '../src/modules/checklist';
import { moduleDepsOf } from '../src/modules/runtime';
import { addTemplate, MORNING, storedRows } from './checklist-helpers';
import { loggedInAgent, resetDb, TEST_TODAY, testDeps, testModules } from './helpers';

type Schedule = NonNullable<Parameters<typeof startModuleJobs>[1]['schedule']>;

const DAY = 24 * 60 * 60 * 1000;

let clock: FixedClock;
let deps: AppDeps;

beforeEach(async () => {
  clock = fixedClock(TEST_TODAY);
  deps = await testDeps({ clock });
  await resetDb(deps.db);
});

describe('the checklist module jobs', () => {
  it('registers ensure today at 00:05 in the time zone', async () => {
    const registered: { expression: string; options: { timezone: string } }[] = [];
    const schedule: Schedule = (expression, _fn, options) => {
      registered.push({ expression, options });
    };
    await startModuleJobs(moduleDepsOf(deps, [checklistModule]), { timezone: 'Asia/Baku', schedule });
    expect(registered).toEqual([{ expression: '5 0 * * *', options: { timezone: 'Asia/Baku' } }]);
  });

  it('stores the new day’s list when it runs and at start, once', async () => {
    await addTemplate(await loggedInAgent(createApp(deps, testModules())), MORNING);
    clock.advance(DAY);
    expect(await storedRows(deps.db, '2026-12-09')).toHaveLength(0);

    const job = checklistModule.jobs![0]!;
    const moduleDeps = moduleDepsOf(deps, [checklistModule]);
    await job.run(moduleDeps);
    await job.atStart!(moduleDeps);
    expect((await storedRows(deps.db, '2026-12-09')).map((row) => row.text)).toEqual(['Stretch', 'Water the plants']);
  });
});
