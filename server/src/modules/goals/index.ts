import type { ServerModule } from '../types';
import { goalsRouter } from './routes';

export const goalsModule: ServerModule = { id: 'goals', router: goalsRouter };
