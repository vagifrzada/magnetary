import { textOf } from '../../lib/i18n';
import { page } from '../../lib/page';
import type { WebModule } from '../types';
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
  preload: () => import('./preload').then((m) => m.preload),
  routes: [page('/goals', () => import('./GoalsPage').then((m) => m.GoalsPage))],
};
