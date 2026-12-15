import type { WebModule } from '../types';
import { AccountPage } from './accounts/AccountPage';
import { AccountsPage } from './accounts/AccountsPage';
import { AccountsIcon, SettingsIcon, TransactionsIcon } from './icons';
import { CategoriesPage } from './settings/CategoriesPage';
import { CategoriesIcon } from './settings/icons';
import { netWorthTile } from './tiles/NetWorthTile';
import { TransactionsPage } from './transactions/TransactionsPage';

export const moneyModule: WebModule = {
  id: 'money',
  more: [
    { label: 'Accounts', to: '/accounts', order: 10, icon: AccountsIcon },
    { label: 'Transactions', to: '/transactions', order: 20, icon: TransactionsIcon },
    { label: 'Settings', to: '/settings', order: 30, icon: SettingsIcon },
  ],
  settings: [
    {
      id: 'categories',
      label: 'Categories and limits',
      description: 'Spending categories and their monthly limits.',
      to: '/settings/categories',
      order: 20,
      icon: CategoriesIcon,
    },
  ],
  tiles: [netWorthTile],
  routes: [
    { path: '/accounts', element: <AccountsPage /> },
    { path: '/accounts/:id', element: <AccountPage /> },
    { path: '/transactions', element: <TransactionsPage /> },
    { path: '/settings/categories', element: <CategoriesPage /> },
  ],
};
