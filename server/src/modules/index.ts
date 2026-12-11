import { checklistModule } from './checklist';
import { cryptoModule } from './crypto';
import { expensesModule } from './expenses';
import { goalsModule } from './goals';
import { moneyModule } from './money';
import type { ServerModule } from './types';

/** Every module of the app, in the order Home shows its tiles. Money comes before expenses: the bill seed needs its categories. */
export const serverModules: readonly ServerModule[] = [
  moneyModule,
  checklistModule,
  expensesModule,
  cryptoModule,
  goalsModule,
];
