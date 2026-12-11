import type { ServerModule } from '../types';
import { MONEY_JOBS } from './jobs';
import { moneyRouter } from './routes';
import { seedCategories } from './seed';

export const moneyModule: ServerModule = {
  id: 'money',
  router: moneyRouter,
  seed: seedCategories,
  jobs: MONEY_JOBS,
};
