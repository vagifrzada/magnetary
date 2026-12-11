import type { WebModule } from '../types';
import { HomePage } from './HomePage';
import { HomeIcon } from './icons';

export const homeModule: WebModule = {
  id: 'home',
  nav: { label: 'Home', to: '/', order: 10, icon: HomeIcon },
  routes: [{ path: '/', element: <HomePage /> }],
};
