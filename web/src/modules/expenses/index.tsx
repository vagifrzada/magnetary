import type { WebModule } from '../types';
import { ExpensesPage } from './ExpensesPage';
import { ReceiptIcon } from './icons';
import { billsTile } from './tiles/BillsTile';
import { paceTile } from './tiles/PaceTile';
import { spentTile } from './tiles/SpentTile';

export const expensesModule: WebModule = {
  id: 'expenses',
  nav: { label: 'Expenses', to: '/expenses', order: 20, icon: ReceiptIcon },
  tiles: [billsTile, paceTile, spentTile],
  routes: [{ path: '/expenses', element: <ExpensesPage /> }],
};
