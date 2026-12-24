import { checklistModule } from './checklist';
import { cryptoModule } from './crypto';
import { expensesModule } from './expenses';
import { goalsModule } from './goals';
import { homeModule } from './home';
import { llmModule } from './llm';
import { moneyModule } from './money';
import { quotesModule } from './quotes';
import { tradingModule } from './trading';
import type { WebModule } from './types';
import { weatherModule } from './weather';

/** Every module the app runs. Adding one here adds its nav entry, More entries and routes. */
export const webModules: readonly WebModule[] = [
  homeModule,
  expensesModule,
  checklistModule,
  goalsModule,
  tradingModule,
  moneyModule,
  cryptoModule,
  quotesModule,
  weatherModule,
  llmModule,
];
