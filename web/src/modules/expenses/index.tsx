import type { WebModule } from '../types';
import { ExpensesPage } from './ExpensesPage';
import { ReceiptIcon } from './icons';

export const expensesModule: WebModule = {
  id: 'expenses',
  nav: { label: 'Expenses', to: '/expenses', order: 20, icon: ReceiptIcon },
  routes: [{ path: '/expenses', element: <ExpensesPage /> }],
};
