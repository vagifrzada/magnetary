import { textOf } from '../../lib/i18n';
import type { WebModule } from '../types';
import { CalculatorPage } from './calculator/CalculatorPage';
import { CalendarPage } from './CalendarPage';
import { TradingIcon } from './icons';
import { StatsPage } from './StatsPage';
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
    { path: '/trading', element: <CalendarPage /> },
    { path: '/trading/calculator', element: <CalculatorPage /> },
    { path: '/trading/stats', element: <StatsPage /> },
  ],
};
