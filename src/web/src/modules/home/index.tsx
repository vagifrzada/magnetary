import { textOf } from '../../lib/i18n';
import type { WebModule } from '../types';
import { HomePage } from './HomePage';
import { HomeIcon } from './icons';
import { clockTile } from './tiles/ClockTile';

export const homeModule: WebModule = {
  id: 'home',
  nav: {
    get label() {
      return textOf({ en: 'Home', az: 'Əsas' });
    },
    to: '/',
    order: 10,
    icon: HomeIcon,
  },
  tiles: [clockTile],
  preload: () => import('./preload').then((m) => m.preload),
  routes: [{ path: '/', element: <HomePage /> }],
};
