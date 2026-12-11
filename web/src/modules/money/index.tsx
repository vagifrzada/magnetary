import type { WebModule } from '../types';
import { AccountsPage } from './accounts/AccountsPage';
import { SettingsPage } from './settings/SettingsPage';
import { netWorthTile } from './tiles/NetWorthTile';
import { TransactionsPage } from './transactions/TransactionsPage';

export const moneyModule: WebModule = {
  id: 'money',
  more: [
    { label: 'Accounts', to: '/accounts', order: 10 },
    { label: 'Transactions', to: '/transactions', order: 20 },
    { label: 'Settings', to: '/settings', order: 30 },
  ],
  tiles: [netWorthTile],
  routes: [
    { path: '/accounts', element: <AccountsPage /> },
    { path: '/transactions', element: <TransactionsPage /> },
    { path: '/settings', element: <SettingsPage /> },
  ],
};
