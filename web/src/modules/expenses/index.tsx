import type { WebModule } from '../types';
import { BillPage } from './bills/BillPage';
import { BillsPage } from './bills/BillsPage';
import { AnalyticsPage } from './AnalyticsPage';
import { ExpensesPage } from './ExpensesPage';
import { MonthlyBillsPage } from './MonthlyBillsPage';
import { ReceiptIcon } from './icons';
import { billsTile } from './tiles/BillsTile';
import { paceTile } from './tiles/PaceTile';
import { spentTile } from './tiles/SpentTile';

export const expensesModule: WebModule = {
  id: 'expenses',
  nav: {
    label: 'Expenses',
    to: '/expenses',
    order: 20,
    icon: ReceiptIcon,
    children: [
      { label: 'Monthly bills', to: '/expenses/monthly-bills' },
      { label: 'Analytics', to: '/expenses/analytics' },
      { label: 'All bills', to: '/expenses/bills' },
    ],
  },
  tiles: [billsTile, paceTile, spentTile],
  routes: [
    { path: '/expenses', element: <ExpensesPage /> },
    { path: '/expenses/monthly-bills', element: <MonthlyBillsPage /> },
    { path: '/expenses/analytics', element: <AnalyticsPage /> },
    { path: '/expenses/bills', element: <BillsPage /> },
    { path: '/expenses/bills/:id', element: <BillPage /> },
  ],
};
