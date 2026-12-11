import { checklistModule } from './checklist';
import { moneyModule } from './money';
import type { ServerModule } from './types';

/** Every module of the app, in the order Home shows its tiles. */
export const serverModules: readonly ServerModule[] = [moneyModule, checklistModule];
