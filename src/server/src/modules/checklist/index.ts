import type { ServerModule } from '../types';
import { CHECKLIST_JOBS } from './jobs';
import { checklistRouter } from './routes';
import { CHECKLIST_TILE_PROVIDERS } from './tiles';

export const checklistModule: ServerModule = {
  id: 'checklist',
  router: checklistRouter,
  jobs: CHECKLIST_JOBS,
  tiles: CHECKLIST_TILE_PROVIDERS,
};
