import type { WebModule } from '../types';
import { AccountPage } from './accounts/AccountPage';
import { AccountsPage } from './accounts/AccountsPage';
import { CategoriesPage } from './settings/CategoriesPage';
import { CategoriesIcon } from './settings/icons';
import { netWorthTile } from './tiles/NetWorthTile';
import { TransactionsPage } from './transactions/TransactionsPage';

export const moneyModule: WebModule = {
  id: 'money',
  more: [
    { label: 'Accounts', to: '/accounts', order: 10 },
    { label: 'Transactions', to: '/transactions', order: 20 },
    { label: 'Settings', to: '/settings', order: 30 },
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
