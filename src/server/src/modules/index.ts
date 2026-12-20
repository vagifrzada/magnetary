import { checklistModule } from './checklist';
import { cryptoModule } from './crypto';
import { expensesModule } from './expenses';
import { goalsModule } from './goals';
import { homeModule } from './home';
import { llmModule } from './llm';
import { moneyModule } from './money';
import { quotesModule } from './quotes';
import type { ServerModule } from './types';
import { weatherModule } from './weather';

/**
 * Every module of the app, in seed, boot and job order; Home's tiles are laid out by each tile's `order` on the web, not
 * by this order. Money comes before expenses: the bill seed needs its categories. Home comes last: it reads every
 * other module's tiles.
 */
export const serverModules: readonly ServerModule[] = [
  moneyModule,
  checklistModule,
  expensesModule,
  cryptoModule,
  goalsModule,
  quotesModule,
  weatherModule,
  llmModule,
  homeModule,
];
