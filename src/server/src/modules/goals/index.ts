import type { ServerModule } from '../types';
import { goalsRouter } from './routes';
import { goalsWeekTile } from './tiles';

export const goalsModule: ServerModule = { id: 'goals', router: goalsRouter, tiles: [goalsWeekTile] };
