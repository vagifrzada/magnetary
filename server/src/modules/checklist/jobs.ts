import type { JobSpec, ModuleDeps } from '../types';
import { ensureDay } from './lists';

async function ensureToday({ db, clock }: ModuleDeps): Promise<void> {
  const today = clock.today();
  await ensureDay(db, today, today, 'read');
}

/** Stores the new day's template to-dos just after midnight, and at start for a server that was down at midnight. */
export const CHECKLIST_JOBS: readonly JobSpec[] = [
  { name: 'ensure today', cron: '5 0 * * *', run: ensureToday, atStart: ensureToday },
];
