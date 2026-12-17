import type { WebModule } from '../types';
import { cryptoTile } from './tiles/CryptoTile';
import { WalletPage } from './WalletPage';

export const cryptoModule: WebModule = {
  id: 'crypto',
  tiles: [cryptoTile],
  routes: [{ path: '/accounts/wallets/:id', element: <WalletPage /> }],
};
