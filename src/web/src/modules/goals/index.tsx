import { textOf } from '../../lib/i18n';
import type { WebModule } from '../types';
import { GoalsPage } from './GoalsPage';
import { GoalsIcon } from './icons';
import { goalsOffline } from './offline';
import { goalsTile } from './tiles/GoalsTile';

export const goalsModule: WebModule = {
  id: 'goals',
  nav: {
    get label() {
      return textOf({ en: 'Goals', az: 'Hədəflər' });
    },
    to: '/goals',
    order: 40,
    icon: GoalsIcon,
  },
  tiles: [goalsTile],
  offline: goalsOffline,
  routes: [{ path: '/goals', element: <GoalsPage /> }],
};
