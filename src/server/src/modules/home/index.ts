import type { ServerModule } from '../types';
import { homeRouter } from './routes';
import { clockTile } from './tiles';

export const homeModule: ServerModule = { id: 'home', router: homeRouter, tiles: [clockTile] };
