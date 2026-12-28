import { textOf } from '../../lib/i18n';
import { page } from '../../lib/page';
import type { WebModule } from '../types';
import { TradingIcon } from './icons';
import { tradingTile } from './tiles/TradingTile';

export const tradingModule: WebModule = {
  id: 'trading',
  nav: {
    get label() {
      return textOf({ en: 'Trading', az: 'Treydinq' });
    },
    to: '/trading',
    order: 35,
    icon: TradingIcon,
    children: [
      {
        get label() {
          return textOf({ en: 'Calendar', az: 'Təqvim' });
        },
        to: '/trading',
      },
      {
        get label() {
          return textOf({ en: 'Calculator', az: 'Kalkulyator' });
        },
        to: '/trading/calculator',
      },
      {
        get label() {
          return textOf({ en: 'Stats', az: 'Statistika' });
        },
        to: '/trading/stats',
      },
      {
        get label() {
          return textOf({ en: 'Plan', az: 'Plan' });
        },
        to: '/trading/plan',
      },
    ],
  },
  tiles: [tradingTile],
  routes: [
    page('/trading', () => import('./CalendarPage').then((m) => m.CalendarPage)),
    page('/trading/calculator', () => import('./calculator/CalculatorPage').then((m) => m.CalculatorPage)),
    page('/trading/stats', () => import('./StatsPage').then((m) => m.StatsPage)),
    page('/trading/plan', () => import('./PlanPage').then((m) => m.PlanPage)),
  ],
};
