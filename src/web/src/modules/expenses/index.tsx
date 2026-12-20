import { tr } from '../../lib/i18n';
import type { WebModule } from '../types';
import { BillPage } from './bills/BillPage';
import { BillsPage } from './bills/BillsPage';
import { AnalyticsPage } from './AnalyticsPage';
import { ExpensesPage } from './ExpensesPage';
import { MonthlyBillsPage } from './MonthlyBillsPage';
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
  routes: [
    { path: '/expenses', element: <ExpensesPage /> },
    { path: '/expenses/monthly-bills', element: <MonthlyBillsPage /> },
    { path: '/expenses/analytics', element: <AnalyticsPage /> },
    { path: '/expenses/bills', element: <BillsPage /> },
    { path: '/expenses/bills/:id', element: <BillPage /> },
  ],
};
