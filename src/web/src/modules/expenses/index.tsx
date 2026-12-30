import { tr } from '../../lib/i18n';
import { page } from '../../lib/page';
import type { WebModule } from '../types';
import { ReceiptIcon } from './icons';
import { messages } from './messages';
import { expensesOffline } from './offline';
import { billsTile } from './tiles/BillsTile';
import { paceTile } from './tiles/PaceTile';
import { spentTile } from './tiles/SpentTile';

export const expensesModule: WebModule = {
  id: 'expenses',
  nav: {
    get label() {
      return tr(messages).expenses;
    },
    to: '/expenses',
    order: 20,
    icon: ReceiptIcon,
    children: [
      {
        get label() {
          return tr(messages).monthlyBills;
        },
        to: '/expenses/monthly-bills',
      },
      {
        get label() {
          return tr(messages).analytics;
        },
        to: '/expenses/analytics',
      },
      {
        get label() {
          return tr(messages).allBills;
        },
        to: '/expenses/bills',
      },
    ],
  },
  tiles: [billsTile, paceTile, spentTile],
  offline: expensesOffline,
  preload: () => import('./preload').then((m) => m.preload),
  routes: [
    page('/expenses', () => import('./ExpensesPage').then((m) => m.ExpensesPage)),
    page('/expenses/monthly-bills', () => import('./MonthlyBillsPage').then((m) => m.MonthlyBillsPage)),
    page('/expenses/analytics', () => import('./AnalyticsPage').then((m) => m.AnalyticsPage)),
    page('/expenses/bills', () => import('./bills/BillsPage').then((m) => m.BillsPage)),
    page('/expenses/bills/:id', () => import('./bills/BillPage').then((m) => m.BillPage)),
  ],
};
