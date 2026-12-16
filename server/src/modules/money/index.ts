import type { ServerModule } from '../types';
import { MONEY_JOBS } from './jobs';
import { moneyRouter } from './routes';
import { seedCategories } from './seed';
import { MONEY_TILE_PROVIDERS } from './tiles';

export const moneyModule: ServerModule = {
  id: 'money',
  router: moneyRouter,
  seedUser: seedCategories,
  jobs: MONEY_JOBS,
  tiles: MONEY_TILE_PROVIDERS,
};
