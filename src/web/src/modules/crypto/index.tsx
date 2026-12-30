import { page } from '../../lib/page';
import type { WebModule } from '../types';
import { cryptoTile } from './tiles/CryptoTile';

export const cryptoModule: WebModule = {
  id: 'crypto',
  tiles: [cryptoTile],
  preload: () => import('./preload').then((m) => m.preload),
  routes: [page('/accounts/wallets/:id', () => import('./WalletPage').then((m) => m.WalletPage))],
};
