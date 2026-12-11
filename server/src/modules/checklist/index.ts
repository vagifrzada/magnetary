import type { ServerModule } from '../types';
import { checklistRouter } from './routes';

export const checklistModule: ServerModule = { id: 'checklist', router: checklistRouter };
