import { createBrowserRouter, redirect, useLoaderData, type DataRouter, type RouteObject } from 'react-router';
import { LoginPage } from './auth/LoginPage';
import { api, ApiError, setUnauthorizedHandler } from '../lib/api';
import { ModulesProvider } from '../modules/context';
import { webModules } from '../modules';
import type { WebModule } from '../modules/types';
import { AppShell } from './AppShell';
import { AppearancePage } from './settings/AppearancePage';
import { SettingsPage } from './settings/SettingsPage';
import { NotFoundPage } from './NotFoundPage';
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
function SessionGate({ modules }: { modules: readonly WebModule[] }) {
  const { reachable } = useLoaderData<typeof requireSession>();
  return reachable ? (
    <ModulesProvider modules={modules}>
      <AppShell />
    </ModulesProvider>
  ) : (
    <SessionError />
  );
}

/**
 * The login page, then every module's routes and the Settings hub with its shell pages inside the session gate, and
 * the not-found page for the rest.
 */
export function createRoutes(modules: readonly WebModule[] = webModules): RouteObject[] {
  return [
    {
      // Any error no page handles ends here rather than on React Router's developer screen.
      errorElement: <RootError />,
      children: [
        { path: '/login', element: <LoginPage /> },
        {
          element: <SessionGate modules={modules} />,
          loader: requireSession,
          HydrateFallback: () => (
            <p role="status" className="p-6 text-ink">
              Loading…
            </p>
          ),
          children: [
            ...modules.flatMap((module) => module.routes),
            { path: '/settings', element: <SettingsPage /> },
            { path: '/settings/appearance', element: <AppearancePage /> },
            { path: '*', element: <NotFoundPage /> },
          ],
        },
      ],
    },
  ];
}

export const routes = createRoutes();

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
