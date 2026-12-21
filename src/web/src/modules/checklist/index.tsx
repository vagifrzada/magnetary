import { textOf } from '../../lib/i18n';
import type { WebModule } from '../types';
import { ChecklistPage } from './ChecklistPage';
import { TickedBoxIcon } from './icons';
import { checklistOffline } from './offline';
import { StatsPage } from './stats/StatsPage';
import { greetingTile } from './tiles/GreetingTile';
import { noteTile } from './tiles/NoteTile';
import { streakTile } from './tiles/StreakTile';
import { todayTile } from './tiles/TodayTile';
import { TemplatePage } from './templates/TemplatePage';
import { TemplatesPage } from './templates/TemplatesPage';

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
  routes: [
    { path: '/checklist', element: <ChecklistPage /> },
    { path: '/checklist/templates', element: <TemplatesPage /> },
    { path: '/checklist/stats', element: <StatsPage /> },
    { path: '/checklist/templates/:id', element: <TemplatePage /> },
  ],
};
