import { BoardPage } from '../../features/board/BoardPage';
import type { WebModule } from '../types';
import { HomeIcon } from './icons';

export const homeModule: WebModule = {
  id: 'home',
  nav: { label: 'Home', to: '/', order: 10, icon: HomeIcon },
  routes: [{ path: '/', element: <BoardPage /> }],
};
