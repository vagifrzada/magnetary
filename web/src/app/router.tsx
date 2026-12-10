import {
  createBrowserRouter,
  redirect,
  useLoaderData,
  type DataRouter,
  type RouteObject,
} from 'react-router';
import { LoginPage } from '../features/auth/LoginPage';
import { AccountsPage } from '../features/accounts/AccountsPage';
import { BoardPage } from '../features/board/BoardPage';
import { WalletPage } from '../features/crypto/WalletPage';
import { DaysPage } from '../features/days/DaysPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { SpendingPage } from '../features/spending/SpendingPage';
import { TransactionsPage } from '../features/transactions/TransactionsPage';
import { api, ApiError, setUnauthorizedHandler } from '../lib/api';
import { AppShell } from './AppShell';
import { RootError } from './RootError';
import { SessionError } from './SessionError';

/** Sends a visitor without a session to the login page. Any other failure is reported to the layout. */
async function requireSession(): Promise<{ reachable: boolean }> {
  try {
    await api('/api/auth/me');
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) throw redirect('/login');
    return { reachable: false };
  }
  return { reachable: true };
}

/** The app shell, or the error screen when the session check could not be answered. */
function SessionGate() {
  const { reachable } = useLoaderData<typeof requireSession>();
  return reachable ? <AppShell /> : <SessionError />;
}

export const routes: RouteObject[] = [
  {
    // Any error no page handles ends here rather than on React Router's developer screen.
    errorElement: <RootError />,
    children: [
      { path: '/login', element: <LoginPage /> },
      {
        element: <SessionGate />,
        loader: requireSession,
        HydrateFallback: () => <p role="status" className="p-6 text-ink">Loading…</p>,
        children: [
          { path: '/', element: <BoardPage /> },
          { path: '/transactions', element: <TransactionsPage /> },
          { path: '/days', element: <DaysPage /> },
          { path: '/accounts', element: <AccountsPage /> },
          { path: '/accounts/wallets/:id', element: <WalletPage /> },
          { path: '/spending', element: <SpendingPage /> },
          { path: '/settings', element: <SettingsPage /> },
        ],
      },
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
