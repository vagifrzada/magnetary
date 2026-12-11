import type { ServerModule } from '../types';
import { expensesRouter } from './routes';
import { seedDefaultBills } from './seed';
import { EXPENSES_TILE_PROVIDERS } from './tiles';

export const expensesModule: ServerModule = {
  id: 'expenses',
  router: expensesRouter,
  seed: seedDefaultBills,
  tiles: EXPENSES_TILE_PROVIDERS,
};
