import type { WebModule } from '../types';
import { GoalsPage } from './GoalsPage';
import { GoalsIcon } from './icons';
import { goalsTile } from './tiles/GoalsTile';

export const goalsModule: WebModule = {
  id: 'goals',
  nav: { label: 'Goals', to: '/goals', order: 40, icon: GoalsIcon },
  tiles: [goalsTile],
  routes: [{ path: '/goals', element: <GoalsPage /> }],
};
