import type { ServerModule } from '../types';
import { homeRouter } from './routes';

export const homeModule: ServerModule = { id: 'home', router: homeRouter };
