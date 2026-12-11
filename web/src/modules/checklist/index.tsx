import { DaysPage } from '../../features/days/DaysPage';
import type { WebModule } from '../types';
import { TickedBoxIcon } from './icons';

export const checklistModule: WebModule = {
  id: 'checklist',
  nav: { label: 'Checklist', to: '/checklist', order: 30, icon: TickedBoxIcon },
  routes: [{ path: '/checklist', element: <DaysPage /> }],
};
