import { textOf } from '../../lib/i18n';
import { page } from '../../lib/page';
import type { WebModule } from '../types';
import { TradingIcon } from './icons';
import { tradingTile } from './tiles/TradingTile';

/** Not in the bottom nav, which holds four modules: it leads the More entries, so the desktop sidebar shows it too. */
export const tradingModule: WebModule = {
  id: 'trading',
  more: [
    {
      get label() {
        return textOf({ en: 'Trading', az: 'Treydinq' });
      },
      to: '/trading',
      order: 5,
      icon: TradingIcon,
    },
  ],
  tiles: [tradingTile],
  routes: [
    page('/trading', () => import('./CalendarPage').then((m) => m.CalendarPage)),
    page('/trading/calculator', () => import('./calculator/CalculatorPage').then((m) => m.CalculatorPage)),
    page('/trading/stats', () => import('./StatsPage').then((m) => m.StatsPage)),
  ],
};
