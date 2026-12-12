import type { WebModule } from '../types';
import { BillPage } from './bills/BillPage';
import { BillsPage } from './bills/BillsPage';
import { ExpensesPage } from './ExpensesPage';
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
      { label: 'Monthly bills', to: '/expenses' },
      { label: 'Analytics', to: '/expenses?tab=analytics' },
      { label: 'All bills', to: '/expenses/bills' },
    ],
  },
  tiles: [billsTile, paceTile, spentTile],
  routes: [
    { path: '/expenses', element: <ExpensesPage /> },
    { path: '/expenses/bills', element: <BillsPage /> },
    { path: '/expenses/bills/:id', element: <BillPage /> },
  ],
};
