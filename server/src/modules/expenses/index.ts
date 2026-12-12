import type { ServerModule } from '../types';
import { EXPENSES_JOBS } from './jobs';
import { expensesRouter } from './routes';
import { seedDefaultBills } from './seed';
import { EXPENSES_TILE_PROVIDERS } from './tiles';

export const expensesModule: ServerModule = {
  id: 'expenses',
  router: expensesRouter,
  seed: seedDefaultBills,
  jobs: EXPENSES_JOBS,
  tiles: EXPENSES_TILE_PROVIDERS,
};
