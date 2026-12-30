import { textOf } from '../../lib/i18n';
import { page } from '../../lib/page';
import type { WebModule } from '../types';
import { TickedBoxIcon } from './icons';
import { checklistOffline } from './offline';
import { greetingTile } from './tiles/GreetingTile';
import { noteTile } from './tiles/NoteTile';
import { streakTile } from './tiles/StreakTile';
import { todayTile } from './tiles/TodayTile';

export const checklistModule: WebModule = {
  id: 'checklist',
  nav: {
    get label() {
      return textOf({ en: 'Checklist', az: 'Gündəlik' });
    },
    to: '/checklist',
    order: 30,
    icon: TickedBoxIcon,
    children: [
      {
        get label() {
          return textOf({ en: 'To-dos', az: 'Tapşırıqlar' });
        },
        to: '/checklist',
      },
      {
        get label() {
          return textOf({ en: 'Templates', az: 'Şablonlar' });
        },
        to: '/checklist/templates',
      },
      {
        get label() {
          return textOf({ en: 'Stats', az: 'Statistika' });
        },
        to: '/checklist/stats',
      },
    ],
  },
  tiles: [greetingTile, todayTile, noteTile, streakTile],
  offline: checklistOffline,
  preload: () => import('./preload').then((m) => m.preload),
  routes: [
    page('/checklist', () => import('./ChecklistPage').then((m) => m.ChecklistPage)),
    page('/checklist/templates', () => import('./templates/TemplatesPage').then((m) => m.TemplatesPage)),
    page('/checklist/stats', () => import('./stats/StatsPage').then((m) => m.StatsPage)),
    page('/checklist/templates/:id', () => import('./templates/TemplatePage').then((m) => m.TemplatePage)),
  ],
};
