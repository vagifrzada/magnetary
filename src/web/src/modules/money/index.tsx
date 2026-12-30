import { textOf } from '../../lib/i18n';
import { page } from '../../lib/page';
import type { WebModule } from '../types';
import { AccountsIcon, SettingsIcon, TransactionsIcon } from './icons';
import { CategoriesIcon, TagsIcon } from './settings/icons';
import { labels } from './labels';
import { moneyOffline } from './offline';
import { netWorthTile } from './tiles/NetWorthTile';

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
  preload: () => import('./preload').then((m) => m.preload),
  routes: [
    page('/accounts', () => import('./accounts/AccountsPage').then((m) => m.AccountsPage)),
    page('/accounts/:id', () => import('./accounts/AccountPage').then((m) => m.AccountPage)),
    page('/transactions', () => import('./transactions/TransactionsPage').then((m) => m.TransactionsPage)),
    page('/settings/categories', () => import('./settings/CategoriesPage').then((m) => m.CategoriesPage)),
    page('/settings/tags', () => import('./tags/TagsPage').then((m) => m.TagsPage)),
  ],
};
