import { monthOf } from '@magnetary/shared';
import { forEachUser } from '../scope';
import type { JobSpec, ModuleDeps } from '../types';
import { ensureMonth } from './months/lists';

async function ensureThisMonth(deps: ModuleDeps): Promise<void> {
  await forEachUser(
    deps,
    async (scope) => {
      const today = scope.clock.today();
      await ensureMonth(scope, monthOf(today), today, 'read');
    },
    'expenses/ensure this month',
  );
}

/**
 * Stores each user's current month list from their bills, by their own clock: every 15 minutes, so a new month is
 * filled within 15 minutes of that user's midnight on the 1st, and at start. Repeating it stores nothing new.
 */
export const EXPENSES_JOBS: readonly JobSpec[] = [
  { name: 'ensure this month', cron: '*/15 * * * *', run: ensureThisMonth, atStart: ensureThisMonth },
];
