import type { WebModule } from '../types';
import { ChecklistPage } from './ChecklistPage';
import { TickedBoxIcon } from './icons';
import { greetingTile } from './tiles/GreetingTile';
import { noteTile } from './tiles/NoteTile';
import { todayTile } from './tiles/TodayTile';

export const checklistModule: WebModule = {
  id: 'checklist',
  nav: { label: 'Checklist', to: '/checklist', order: 30, icon: TickedBoxIcon },
  tiles: [greetingTile, todayTile, noteTile],
  routes: [{ path: '/checklist', element: <ChecklistPage /> }],
};
