import { WalletPage } from '../../features/crypto/WalletPage';
import type { WebModule } from '../types';

export const cryptoModule: WebModule = {
  id: 'crypto',
  routes: [{ path: '/accounts/wallets/:id', element: <WalletPage /> }],
};
