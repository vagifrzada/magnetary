import { monthOf } from '@magnetary/shared';
import type { JobSpec, ModuleDeps } from '../types';
import { ensureMonth } from './months/lists';

async function ensureThisMonth({ db, clock }: ModuleDeps): Promise<void> {
  const today = clock.today();
  await ensureMonth(db, monthOf(today), today, 'read');
}

/** Stores the new month's list just after midnight on the 1st, and at start for a server that was down then. */
export const EXPENSES_JOBS: readonly JobSpec[] = [
  { name: 'ensure this month', cron: '5 0 1 * *', run: ensureThisMonth, atStart: ensureThisMonth },
];
