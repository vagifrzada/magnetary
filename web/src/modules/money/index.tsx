import { AccountsPage } from '../../features/accounts/AccountsPage';
import { SettingsPage } from '../../features/settings/SettingsPage';
import { TransactionsPage } from '../../features/transactions/TransactionsPage';
import type { WebModule } from '../types';

export const moneyModule: WebModule = {
  id: 'money',
  more: [
    { label: 'Accounts', to: '/accounts', order: 10 },
    { label: 'Transactions', to: '/transactions', order: 20 },
    { label: 'Settings', to: '/settings', order: 30 },
  ],
  routes: [
    { path: '/accounts', element: <AccountsPage /> },
    { path: '/transactions', element: <TransactionsPage /> },
    { path: '/settings', element: <SettingsPage /> },
  ],
};
