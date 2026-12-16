import { forEachUser } from '../scope';
import type { JobSpec, ModuleDeps } from '../types';
import { ensureDay } from './lists';

async function ensureToday(deps: ModuleDeps): Promise<void> {
  await forEachUser(
    deps,
    async (scope) => {
      const today = scope.clock.today();
      await ensureDay(scope, today, today, 'read');
    },
    'checklist/ensure today',
  );
}

/**
 * Stores each user's current day from their templates, by their own clock: every 15 minutes, so a new day is filled
 * within 15 minutes of that user's midnight wherever they are, and at start. Repeating it is a read that stores nothing new.
 */
export const CHECKLIST_JOBS: readonly JobSpec[] = [
  { name: 'ensure today', cron: '*/15 * * * *', run: ensureToday, atStart: ensureToday },
];
