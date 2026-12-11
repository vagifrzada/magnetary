import type { ServerModule } from '../types';
import { expensesRouter } from './routes';
import { seedDefaultBills } from './seed';

export const expensesModule: ServerModule = { id: 'expenses', router: expensesRouter, seed: seedDefaultBills };
