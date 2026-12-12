import type { WebModule } from '../types';
import { GoalsPage } from './GoalsPage';
import { GoalsIcon } from './icons';

export const goalsModule: WebModule = {
  id: 'goals',
  nav: { label: 'Goals', to: '/goals', order: 40, icon: GoalsIcon },
  routes: [{ path: '/goals', element: <GoalsPage /> }],
};
