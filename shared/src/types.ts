import type { DisplayCurrency } from './money';
import type { ChecklistItem, LimitView } from './modules/expenses/types';

// Response views. Amounts are integer minor units.

export type ComingUpItem = ChecklistItem & { overdue: boolean };

export type BoardView = {
  today: string;
  month: string;
  currency: DisplayCurrency;
  netWorth: {
    totalMinor: number;
    banksMinor: number;
    cryptoMinor: number;
    /** Current total minus the snapshot on the last day of the previous month, or null without that snapshot. */
    changeMonthMinor: number | null;
  };
  limits: LimitView[];
  leftToSpendMinor: number;
  comingUp: ComingUpItem[];
  bills: { paid: number; total: number };
};
