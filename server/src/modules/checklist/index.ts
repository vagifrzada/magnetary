import type { ServerModule } from '../types';
import { CHECKLIST_JOBS } from './jobs';
import { checklistRouter } from './routes';

export const checklistModule: ServerModule = { id: 'checklist', router: checklistRouter, jobs: CHECKLIST_JOBS };
