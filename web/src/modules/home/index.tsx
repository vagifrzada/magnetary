import type { WebModule } from '../types';
import { HomePage } from './HomePage';
import { HomeIcon } from './icons';
import { clockTile } from './tiles/ClockTile';

export const homeModule: WebModule = {
  id: 'home',
  nav: { label: 'Home', to: '/', order: 10, icon: HomeIcon },
  tiles: [clockTile],
  routes: [{ path: '/', element: <HomePage /> }],
};
