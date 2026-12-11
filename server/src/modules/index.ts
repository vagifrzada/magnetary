import { checklistModule } from './checklist';
import { cryptoModule } from './crypto';
import { expensesModule } from './expenses';
import { goalsModule } from './goals';
import { homeModule } from './home';
import { moneyModule } from './money';
import type { ServerModule } from './types';

/**
 * Every module of the app, in the order Home shows its tiles. Money comes before expenses: the bill seed needs its
 * categories. Home comes last: it reads every other module's tiles.
 */
export const serverModules: readonly ServerModule[] = [
  moneyModule,
  checklistModule,
  expensesModule,
  cryptoModule,
  goalsModule,
  homeModule,
];
