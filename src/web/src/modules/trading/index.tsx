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
          return textOf({ en: 'Stats', az: 'Statistika' });
        },
        to: '/trading',
      },
      {
        get label() {
          return textOf({ en: 'Calendar', az: 'Təqvim' });
        },
        to: '/trading/calendar',
      },
      {
        get label() {
          return textOf({ en: 'Calculator', az: 'Kalkulyator' });
        },
        to: '/trading/calculator',
      },
      {
        get label() {
          return textOf({ en: 'Review', az: 'Təhlil' });
        },
        to: '/trading/review',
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
  preload: () => import('./preload').then((m) => m.preload),
  routes: [
    page('/trading', () => import('./StatsPage').then((m) => m.StatsPage)),
    page('/trading/calendar', () => import('./CalendarPage').then((m) => m.CalendarPage)),
    page('/trading/calculator', () => import('./calculator/CalculatorPage').then((m) => m.CalculatorPage)),
    page('/trading/review', () => import('./ReviewPage').then((m) => m.ReviewPage)),
    page('/trading/plan', () => import('./PlanPage').then((m) => m.PlanPage)),
  ],
};
