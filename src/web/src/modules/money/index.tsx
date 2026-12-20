import { textOf } from '../../lib/i18n';
import type { WebModule } from '../types';
import { AccountPage } from './accounts/AccountPage';
import { AccountsPage } from './accounts/AccountsPage';
import { AccountsIcon, SettingsIcon, TransactionsIcon } from './icons';
import { CategoriesPage } from './settings/CategoriesPage';
import { CategoriesIcon, TagsIcon } from './settings/icons';
import { TagsPage } from './tags/TagsPage';
import { labels } from './labels';
import { moneyOffline } from './offline';
import { netWorthTile } from './tiles/NetWorthTile';
import { TransactionsPage } from './transactions/TransactionsPage';

export const moneyModule: WebModule = {
  id: 'money',
  more: [
    {
      get label() {
        return textOf(labels.accounts);
      },
      to: '/accounts',
      order: 10,
      icon: AccountsIcon,
    },
    {
      get label() {
        return textOf(labels.transactions);
      },
      to: '/transactions',
      order: 20,
      icon: TransactionsIcon,
    },
    {
      get label() {
        return textOf(labels.settings);
      },
      to: '/settings',
      order: 30,
      icon: SettingsIcon,
    },
  ],
  settings: [
    {
      id: 'categories',
      get label() {
        return textOf(labels.categories);
      },
      get description() {
        return textOf(labels.categoriesDescription);
      },
      to: '/settings/categories',
      order: 20,
      icon: CategoriesIcon,
    },
    {
      id: 'tags',
      get label() {
        return textOf(labels.tags);
      },
      get description() {
        return textOf(labels.tagsDescription);
      },
      to: '/settings/tags',
      order: 22,
      icon: TagsIcon,
    },
  ],
  tiles: [netWorthTile],
  offline: moneyOffline,
  routes: [
    { path: '/accounts', element: <AccountsPage /> },
    { path: '/accounts/:id', element: <AccountPage /> },
    { path: '/transactions', element: <TransactionsPage /> },
    { path: '/settings/categories', element: <CategoriesPage /> },
    { path: '/settings/tags', element: <TagsPage /> },
  ],
};
