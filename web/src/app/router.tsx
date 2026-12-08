import { createBrowserRouter, redirect, type DataRouter, type RouteObject } from 'react-router';
import { LoginPage } from '../features/auth/LoginPage';
import { AccountsPage } from '../features/accounts/AccountsPage';
import { BoardPage } from '../features/board/BoardPage';
import { DaysPage } from '../features/days/DaysPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { SpendingPage } from '../features/spending/SpendingPage';
import { TransactionsPage } from '../features/transactions/TransactionsPage';
import { api, ApiError, setUnauthorizedHandler } from '../lib/api';
import { AppShell } from './AppShell';

/** Sends a visitor without a session to the login page. Any other failure is left to the pages. */
async function requireSession(): Promise<null> {
  try {
    await api('/api/auth/me');
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) throw redirect('/login');
  }
  return null;
}

export const routes: RouteObject[] = [
  { path: '/login', element: <LoginPage /> },
  {
    element: <AppShell />,
    loader: requireSession,
    HydrateFallback: () => <p role="status" className="p-6 text-ink">Loading…</p>,
    children: [
      { path: '/', element: <BoardPage /> },
      { path: '/transactions', element: <TransactionsPage /> },
      { path: '/days', element: <DaysPage /> },
      { path: '/accounts', element: <AccountsPage /> },
      { path: '/spending', element: <SpendingPage /> },
      { path: '/settings', element: <SettingsPage /> },
    ],
  },
];

/** A 401 from any later request sends the user back to the login page. */
export function redirectToLoginOnUnauthorized(router: Pick<DataRouter, 'state' | 'navigate'>): void {
  setUnauthorizedHandler(() => {
    if (router.state.location.pathname === '/login') return;
    void router.navigate('/login', { replace: true });
  });
}

export function createAppRouter(): DataRouter {
  const router = createBrowserRouter(routes);
  redirectToLoginOnUnauthorized(router);
  return router;
}
