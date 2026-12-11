import type { WebModule } from '../types';
import { WalletPage } from './WalletPage';

export const cryptoModule: WebModule = {
  id: 'crypto',
  routes: [{ path: '/accounts/wallets/:id', element: <WalletPage /> }],
};
