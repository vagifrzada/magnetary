import type { WebModule } from '../types';
import { ChecklistPage } from './ChecklistPage';
import { TickedBoxIcon } from './icons';

export const checklistModule: WebModule = {
  id: 'checklist',
  nav: { label: 'Checklist', to: '/checklist', order: 30, icon: TickedBoxIcon },
  routes: [{ path: '/checklist', element: <ChecklistPage /> }],
};
